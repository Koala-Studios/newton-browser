// Keeps a session's actions to the store or account it was started for. Several of them can share one sign-in, so a page
// may be in another one's at any time. Looks right before the first input of an action, and only on the sites it was given.
import { EngineError, judgeAddress, showsAccount, signInAddress, type EngineInputAction, type EnginePageStamp, type EngineTarget, type SessionAccount, type ShownWords } from "@newton-browser/core";
import type { CommandContext } from "./command-context.ts";
import type { NodeBinding } from "./page-directory.ts";

/** Actions that change nothing, or that lead back: they work anywhere. */
const ANYWHERE = new Set<EngineInputAction["kind"]>(["navigate", "back", "forward", "reload", "scroll", "hover", "move", "wait_for", "resize", "dialog_dismiss", "close_page", "sign_in_fill"]);
/** How long a new page may take to show its account, and a text to become the name. */
const APPEAR_MS = 4_000, KNOWN_MS = 1_000, CHANGE_MS = 400, LOOK_MS = 150;
/** How long a page that shows no account counts as in the one its tab last showed. */
const REMEMBERED_MS = 10 * 60_000;

export type AccountPage = Readonly<{ url?: string | undefined; openerPageId?: string | undefined }>;
export type SessionAccountDeps = Readonly<{
  page: (pageId: string) => AccountPage;
  /** Every element the target finds; none when there is none yet. */
  find: (context: CommandContext, page: EnginePageStamp, target: EngineTarget) => Promise<readonly NodeBinding[]>;
  /** What an element shows, and whether it is to be seen; undefined when it left. */
  words: (context: CommandContext, binding: NodeBinding) => Promise<(ShownWords & { visible: boolean }) | undefined>;
  /** What the action would press. */
  pressed: (context: CommandContext, page: EnginePageStamp, action: EngineInputAction) => Promise<NodeBinding | undefined>;
  /** Whether the page asks for a password, a code or a passkey. */
  asksSignIn: (context: CommandContext, page: EnginePageStamp) => Promise<boolean>;
}>;
type Look = { here: boolean; shown?: string; controls: readonly NodeBinding[] };

export class SessionAccountGuard {
  private readonly accounts: readonly SessionAccount[];
  private readonly deps: SessionAccountDeps;
  private readonly controls = new Map<string, readonly NodeBinding[]>();
  /** When a tab last showed the account of a place. */
  private readonly seen = new Map<string, number>();
  /** The document of each tab that had its time to show an account. */
  private readonly waited = new Map<string, number>();
  constructor(accounts: readonly SessionAccount[], deps: SessionAccountDeps) { this.accounts = accounts; this.deps = deps; }

  /** The check to make before this action's input, or undefined for one that may happen anywhere. */
  before(context: CommandContext, page: () => EnginePageStamp, action: EngineInputAction, dialog?: string): (() => Promise<void>) | undefined {
    if (ANYWHERE.has(action.kind) || dialog === "beforeunload" || dialog === "alert") return undefined;
    let checked: string | undefined;
    return async () => {
      const at = page(), { url } = this.deps.page(at.pageId), key = `${at.documentGeneration} ${url}`;
      // Once an action, unless the page went somewhere else meanwhile.
      if (key === checked) return;
      await this.check(context, at, action, url, dialog !== undefined);
      checked = key;
    };
  }
  private async check(context: CommandContext, page: EnginePageStamp, action: EngineInputAction, url: string | undefined, blocked: boolean): Promise<void> {
    const { state, accounts, named } = judgeAddress(url, this.accounts);
    if (state === "free") return;
    const at = (url ?? "").split(/[?#]/u)[0]!.slice(0, 200);
    if (state === "elsewhere") {
      if (!named && !blocked && await this.deps.asksSignIn(context, page)) return;
      throw refused(`The page is at ${at}, and this session belongs at ${accounts.map(item => item.url).join(" or ")}. Navigate there to act.`);
    }
    // A page behind an open dialog does not answer; the click that opened it was checked.
    if (blocked) return;
    const names = accounts.map(item => JSON.stringify(item.name)).join(" or "), look = await this.look(context, page, accounts, url);
    if (look === undefined || look.here || await this.switching(context, page, action, accounts, look)) return;
    const way = `To switch, use that control: a click on it, the name typed as a search and a click on an entry with exactly that name go through.`;
    throw refused(look.shown === undefined ? `The page at ${at} does not show its account, and this session belongs to ${names}. Navigate to ${accounts[0]!.url}, which shows it, then come back.`
      : `The page at ${at} is in ${JSON.stringify(look.shown)}, and this session belongs to ${names}. ${way}`);
  }
  /** What the page shows of its account, once it had time to; undefined where a page that shows none may be acted on. */
  private async look(context: CommandContext, page: EnginePageStamp, accounts: readonly SessionAccount[], url: string | undefined): Promise<Look | undefined> {
    const tabs = [page.pageId, this.deps.page(page.pageId).openerPageId].filter(id => id !== undefined), site = accounts[0]!.url;
    const known = tabs.some(id => performance.now() - (this.seen.get(`${id} ${site}`) ?? -Infinity) < REMEMBERED_MS);
    const started = performance.now(), young = this.waited.get(page.pageId) !== page.documentGeneration;
    for (;;) {
      const look = await this.read(context, page, accounts);
      if (look.here) { this.seen.set(`${page.pageId} ${site}`, performance.now()); return look; }
      if (look.shown === undefined && (signInAddress(url) || await this.deps.asksSignIn(context, page))) return undefined;
      const limit = !young ? 0 : look.shown !== undefined ? CHANGE_MS : known ? KNOWN_MS : APPEAR_MS;
      if (performance.now() - started >= limit || context.deadline - performance.now() < CHANGE_MS) {
        this.waited.set(page.pageId, page.documentGeneration);
        // One sign-in has one account open, so a tab that shows another says it of every tab.
        if (look.shown !== undefined) for (const key of [...this.seen.keys()]) if (key.endsWith(` ${site}`)) this.seen.delete(key);
        return look.shown === undefined && known ? undefined : look;
      }
      await context.read(() => new Promise<void>(resolve => { setTimeout(resolve, LOOK_MS); }));
    }
  }
  private async read(context: CommandContext, page: EnginePageStamp, accounts: readonly SessionAccount[]): Promise<Look> {
    const controls: NodeBinding[] = [];
    let shown: string | undefined;
    for (const account of accounts) {
      const key = `${page.pageId} ${JSON.stringify(account.target)}`, kept = this.controls.get(key), read = (binding: NodeBinding) => this.deps.words(context, binding);
      let found = kept ?? [], words = await Promise.all(found.map(read));
      if (!words.length || words.includes(undefined)) {
        found = await this.deps.find(context, page, account.target!); words = await Promise.all(found.map(read));
        this.controls.set(key, found);
      }
      controls.push(...found);
      // A page can hold a second one for another width, not drawn.
      const said = words.filter(item => item !== undefined), drawn = said.filter(item => item.visible), told = (drawn.length ? drawn : said).filter(item => item.lines.length || item.labels.length);
      if (told.length && told.every(item => showsAccount(item, account.name!, account.target!.kind === "semantic" ? account.target!.name : ""))) return { here: true, controls };
      shown ??= told.flatMap(item => [...item.lines.map(line => { const drawn = item.initials.find(initials => line.startsWith(initials)); return drawn ? line.slice(drawn.length).trim() : line; }), ...item.labels]).find(Boolean)?.slice(0, 80);
    }
    return { here: false, controls, ...(shown === undefined ? {} : { shown }) };
  }
  /** Whether the action is a step of choosing the session's account: only that may be done in another one. */
  private async switching(context: CommandContext, page: EnginePageStamp, action: EngineInputAction, accounts: readonly SessionAccount[], look: Look): Promise<boolean> {
    const named = (words: ShownWords): boolean => accounts.some(account => showsAccount(words, account.name!));
    if (action.kind === "fill" || action.kind === "type") return named({ lines: [action.value], initials: [], labels: [] });
    if (action.kind !== "click" && action.kind !== "click_at") return false;
    const pressed = await this.deps.pressed(context, page, action);
    if (!pressed) return false;
    if (look.controls.some(control => control.frameId === pressed.frameId && control.backendNodeId === pressed.backendNodeId)) return true;
    const words = await this.deps.words(context, pressed);
    return words !== undefined && named(words);
  }
}

function refused(where: string): EngineError {
  return new EngineError("other_account", undefined, `${where} Nothing was sent. Reading, scrolling and navigating work anywhere.`);
}

/** With `this` the element: what it shows, for telling an account's name. Never a field's value. */
export const SHOWN_WORDS = String.raw`function(){
  if(!this.isConnected)return null;
  const text=this.innerText||this.textContent||(this.shadowRoot?this.shadowRoot.textContent:'')||'';
  const lines=String(text).slice(0,4000).split('\n').map(line=>line.trim().slice(0,200)).filter(Boolean).slice(0,40),initials=[];
  const walker=this.ownerDocument.createTreeWalker(this,4);
  for(let node=walker.nextNode(),count=0;node&&count<200;node=walker.nextNode(),count++){const part=node.data.trim();if(/^[\p{Lu}\p{N}]{1,3}$/u.test(part))initials.push(part);}
  const labels=[this.getAttribute('aria-label'),this.getAttribute('title')].filter(Boolean).map(label=>label.slice(0,200));
  return {lines,initials,labels,visible:this.getClientRects().length>0&&this.checkVisibility({visibilityProperty:true})};
}`;
/** Whether the frame asks for a sign-in: a password, one-time code or passkey field in a short form, not a page of settings. */
export const ASKS_SIGN_IN = String.raw`(()=>{const shown=[...document.querySelectorAll('input:not([type=hidden])')].filter(field=>field.getClientRects().length&&field.checkVisibility({visibilityProperty:true}));
  return shown.length<=8&&shown.some(field=>field.type==='password'||/one-time-code|webauthn/.test(field.autocomplete||field.getAttribute('autocomplete')||''));})()`;
