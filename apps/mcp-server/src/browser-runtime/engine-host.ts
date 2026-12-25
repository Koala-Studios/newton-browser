import { randomInt, randomUUID } from "node:crypto";
import { EngineError, boundedInteger, boundedString, exactObject, normalizeEngineUrl, parseSessionAccount, signInSiteName, type SessionAccount } from "@newton-browser/core";
import { SessionEngine } from "@newton-browser/driver/session-engine";
import { PageExecutor, forgetSiteOnWire, type SignInAdoption, type SignInState } from "@newton-browser/driver/page-executor";
import type { EngineConnection } from "@newton-browser/driver/connection";
import type { EngineFrame, EngineFrameOptions, EngineOperatorInput, EngineSessionEvent, EngineWebAuthnCredential } from "@newton-browser/driver/session-live";
import { launchOwnedBrowserRuntime, type LaunchOwnedBrowserRuntimeOptions, type OwnedBrowserRuntime } from "./owned-browser-runtime.ts";
import type {ExistingDiscovery} from '../existing-connection.ts';
import type { SiteNotes } from "../site-notes.ts";
import type { CallRecord } from "../call-log.ts";
import { DEFAULT_BROWSER_DISPLAY, type BrowserDisplay } from "./chromium-process.ts";
/** Without an instanceId: the one connected browser, for a new tab only (a tab's ID means nothing outside its browser). */
export type ExistingPageRequest={connectionId?:string;tabId?:number;instanceId?:string};
/** Sign-in maintenance of a shared login source: an ordinary engine session whose closure can publish a new generation. */
export type LoginMaintenance = { begin(sourceId: string, display: BrowserDisplay): Promise<{ connection: EngineConnection; finish(publish: boolean): Promise<{ generation: string } | undefined> }> };

export async function ownedEngineConnection(options: LaunchOwnedBrowserRuntimeOptions): Promise<EngineConnection> {
  return engineConnectionFromRuntime(await launchOwnedBrowserRuntime({ ...options, headless: true }), { downloads: true });
}

/** A sign-in session's profile becomes the shared login, so only working sessions save downloads. */
export function engineConnectionFromRuntime(runtime: OwnedBrowserRuntime, options: { downloads?: boolean } = {}): EngineConnection {
  const bootstrap = runtime.claimDriverBootstrap();
  const controller = new AbortController();
  void runtime.unavailable.then(() => controller.abort());
  return { ownsBrowser: true, wire: bootstrap.transport, rootTargetId: bootstrap.rootTargetId, epoch: randomUUID(), claimGeneration: 1, signal: controller.signal,
    ...(options.downloads ? { downloadDirectory: runtime.downloadDirectory } : {}), close: () => runtime.close() };
}

/** session.start fields that only an owned browser takes, and what to do instead in the operator's own browser. */
const OWNED_ONLY: Readonly<Record<string, string>> = Object.freeze({
  url: "put it in target: {kind: \"new_tab\", url, instanceId}.",
  sourceId: "the tab already has the person's sign-in.",
  viewport: "the tab keeps its window's size; change the page width with browser.act resize.",
  locale: "the tab keeps the browser's language.",
  timezone: "the tab keeps the browser's time zone.",
  collect: "call browser.console or browser.network once the session starts.",
});

/** own: only the session's own tab. any: a new tab too, waiting a few seconds for the browser. any_now: without that wait. */
type TabSearch = "own" | "any" | "any_now";
type OpenedSession = { connection: EngineConnection; mode: unknown; connect: () => Promise<EngineConnection>; usedAt: number; timeoutMs: number;
  viewport?: { width: number; height: number }; timezone?: string; onEvent?: (event: EngineSessionEvent) => void; timer?: ReturnType<typeof setTimeout>;
  /** Where the session's actions are kept to. */
  account?: readonly SessionAccount[];
  /** Its browser or tab was closed while idle, at this page. */
  closed?: { pageId: string; url?: string };
  /** An owned browser's sign-in, kept in this process only while the browser is closed. */
  signIn?: SignInState;
  reopened?: { reason: "idle" | "connection_lost"; url?: string; fresh: boolean } };

export class EngineHost {
  static START_STOP_BOUND_MS = 15_000;
  /** A client keeps its server running for days after its work ended. In one month's use 35 of 543 sessions were never
   * stopped, and 40 of 30,298 calls came more than half an hour after the one before; those find their page opened again. */
  static readonly SESSION_IDLE_MS = 30 * 60_000;
  private readonly connect: (sourceId?: string, display?: BrowserDisplay) => Promise<EngineConnection>;
  private readonly connectExisting: ((input: ExistingPageRequest) => Promise<EngineConnection>) | undefined;
  private readonly sessions = new Map<string, SessionEngine>();
  private readonly executors = new Map<string, PageExecutor>();
  private readonly opened = new Map<string, OpenedSession>();
  private readonly reopening = new Map<string, Promise<void>>();
  /** After this long without a call a session's browser or tab is closed; its next call opens it again. Set by a host
   * whose client may simply never come back (the stdio server and the bridge), which then also calls `ready`; an
   * embedding host ends and restores its sessions itself. */
  idleMs: number | undefined;
  private closing = false;
  private readonly starts = new Set<Promise<unknown>>();
  private readonly discoverExisting:(()=>Promise<ExistingDiscovery>)|undefined;
  private readonly maintenance: LoginMaintenance | undefined;
  private readonly maintenanceFinish = new Map<string, (publish: boolean) => Promise<{ generation: string } | undefined>>();
  /** Where browser.watch with notify file writes its JSON lines: set by a host whose harness can read them (the stdio
   * server and the bridge), never by an embedding host, whose model cannot. */
  watchDirectory: string | undefined;
  /** Told the facts of each tool call (see call-log.ts), when the operator turned the local call log on. */
  onCall: ((record: CallRecord) => void) | undefined;
  /** The operator's notes about sites, given to a session once when it lands on one. */
  siteNotes: SiteNotes | undefined;
  /** The connected client's name for that log. */
  clientName: string | undefined;
  constructor(connect: (sourceId?: string, display?: BrowserDisplay) => Promise<EngineConnection>, connectExisting?: (input: ExistingPageRequest) => Promise<EngineConnection>,discoverExisting?:()=>Promise<ExistingDiscovery>, maintenance?: LoginMaintenance) {
    this.connect = connect; this.connectExisting = connectExisting;this.discoverExisting=discoverExisting;this.maintenance=maintenance;
  }
  /** `host` options come only from the embedding process, never from model arguments. */
  async start(raw: unknown, host: { authenticator?: readonly EngineWebAuthnCredential[]; onEvent?: (event: EngineSessionEvent) => void; maintenanceOf?: string } = {}) {
    const args = exactObject(raw, ["mode", "url", "sourceId", "target", "connectionId", "viewport", "locale", "timezone", "collect", "account", "timeoutMs"]);
    const mode = args.mode === undefined ? "owned" : args.mode;
    let url: string | undefined;
    let connect: () => Promise<EngineConnection>;
    let display: BrowserDisplay | undefined;
    let finish: ((publish: boolean) => Promise<{ generation: string } | undefined>) | undefined;
    let timezone: string | undefined;
    const collect = parseCollect(args.collect);
    const account = args.account === undefined ? undefined : parseSessionAccount(args.account);
    const timeoutMs = args.timeoutMs === undefined ? 30_000 : boundedInteger(args.timeoutMs, 1_000, 120_000);
    if (mode === "owned") {
      for (const key of ["connectionId", "target"]) if (args[key] !== undefined) throw new EngineError("invalid_arguments", undefined, `${key} is for mode existing (the operator's own browser); mode owned opens url in its own browser.`);
      exactObject(args, ["mode", "url", "sourceId", "viewport", "locale", "timezone", "collect", "account", "timeoutMs"]);
      url = normalizeEngineUrl(args.url);
      const sourceId = args.sourceId === undefined ? undefined : boundedString(args.sourceId, 120);
      // A connectionId or instanceId from browser.existing.discover is not a login source; as one it would open a new,
      // empty, signed-out profile instead of the operator's browser.
      if (sourceId !== undefined && /^(?:existing_[a-f0-9]{24}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(sourceId)) throw new EngineError("invalid_arguments", "source_is_existing_browser");
      const viewport = args.viewport === undefined ? DEFAULT_BROWSER_DISPLAY : exactObject(args.viewport, ["width", "height"]);
      const locale = args.locale === undefined ? undefined : boundedString(args.locale, 35);
      if (locale !== undefined && !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u.test(locale)) throw new EngineError("invalid_arguments");
      display = { width: boundedInteger(viewport.width, 320, 3840), height: boundedInteger(viewport.height, 240, 2160), ...(locale ? { locale } : {}) };
      if (args.timezone !== undefined) {
        timezone = boundedString(args.timezone, 64);
        if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/u.test(timezone)) throw new EngineError("invalid_arguments");
      }
      const requested = display;
      if (host.maintenanceOf !== undefined) {
        if (!this.maintenance || sourceId !== undefined) throw new EngineError("unsupported_capability");
        const maintenance = this.maintenance, source = boundedString(host.maintenanceOf, 120);
        connect = async () => { const begun = await maintenance.begin(source, requested); finish = begun.finish; return begun.connection; };
      } else connect = () => this.connect(sourceId, requested);
    } else if (mode === "existing" && this.connectExisting) {
      // An address alone is a new tab there.
      const short = args.target === undefined && args.url !== undefined;
      const ownedOnly = Object.keys(args).find(key => key in OWNED_ONLY && !(short && key === "url"));
      if (ownedOnly) throw new EngineError("invalid_arguments", undefined, `${ownedOnly} is for mode owned; in mode existing ${OWNED_ONLY[ownedOnly]}`);
      exactObject(args, ["mode", short ? "url" : "target", "connectionId", "account", "timeoutMs"]);
      const target = exactObject(short ? { kind: "new_tab", url: args.url } : args.target, ["kind", "tabId", "instanceId", "url"]);
      if (target.kind !== "tab"&&target.kind!=='new_tab') throw new EngineError("unsupported_capability");
      exactObject(target,target.kind==='tab'?['kind','tabId','instanceId']:['kind','url','instanceId']);
      if(target.kind==='new_tab')url=normalizeEngineUrl(target.url);
      const input:ExistingPageRequest = { ...(target.kind==='tab'?{tabId:boundedInteger(target.tabId,1,Number.MAX_SAFE_INTEGER)}:{}), ...(target.kind==='new_tab'&&target.instanceId===undefined?{}:{instanceId: boundedString(target.instanceId, 120)}),
        ...(args.connectionId === undefined ? {} : { connectionId: boundedString(args.connectionId, 120) }) };
      connect = () => this.connectExisting!(input);
    } else throw new EngineError("unsupported_capability");
    if (this.closing) throw new EngineError("session_closed");
    if (this.sessions.size + this.starts.size >= 16) throw new EngineError("work_limit", undefined, "16 sessions are open, the most there can be; browser.sessions.list shows them. Stop one no longer needed with browser.session.stop.");
    const start = (async () => {
      const connection = await connect().catch(launchFailure);
      const executor = new PageExecutor(connection);
      if (account) executor.keepTo(account);
      const unsubscribe = host.onEvent ? executor.subscribeEvents(host.onEvent) : undefined;
      try {
        if (this.closing) throw new EngineError("session_closed");
        const observation = await executor.start(url, { timeoutMs, ...(host.authenticator ? { authenticator: host.authenticator } : {}), ...(display ? { viewport: { width: display.width, height: display.height } } : {}), ...(timezone ? { timezone } : {}), ...(collect.length ? { collect } : {}) });
        if (this.closing) throw new EngineError("session_closed");
        const sessionId = this.newSessionId();
        const engine = new SessionEngine(sessionId, executor);
        this.sessions.set(sessionId, engine);
        this.executors.set(sessionId, executor);
        // A sign-in session ends with its sign-in; it is never opened again.
        if (!finish) {
          this.opened.set(sessionId, { connection, mode, connect, usedAt: performance.now(), timeoutMs, ...(account ? { account } : {}), ...(display ? { viewport: { width: display.width, height: display.height } } : {}), ...(timezone ? { timezone } : {}), ...(host.onEvent ? { onEvent: host.onEvent } : {}) });
          this.watchIdle(sessionId);
        }
        if (finish) this.maintenanceFinish.set(sessionId, finish);
        return { sessionId, mode, capabilities: ["fill", "type", "clear", "edit", "click", "hover", "drag", "move", "click_at", "select", "press", "scroll", "navigate", "back", "forward", "reload", "wait_for", "dialog_accept", "dialog_dismiss", "set_files", "resize", "sequence", "records", "document", "screenshot"], ...(connection.loginSites ? { loginSites: connection.loginSites } : {}), nextCommandId: 1, page: executor.bindPage(), observation };
      } catch (error) { unsubscribe?.(); await executor.close(); await finish?.(false).catch(() => undefined); throw error; }
    })();
    this.starts.add(start);
    try { return await start; } finally { this.starts.delete(start); }
  }
  /** Short, because the model writes it out in every call: a UUID here cost it about 35 tokens, a quarter of a second,
   * each time. The letter keeps it a string. */
  private newSessionId(): string {
    for (;;) { const id = `s${randomInt(100_000_000, 1_000_000_000)}`; if (!this.sessions.has(id)) return id; }
  }
  session(id: unknown): SessionEngine {
    const session = this.sessions.get(boundedString(id, 120));
    if (!session) throw new EngineError("session_closed");
    return session;
  }
  consoleRecords(id: unknown, options: Parameters<PageExecutor["consoleRecords"]>[0]) { return this.executor(id).consoleRecords(options); }
  networkRecords(id: unknown, options: Parameters<PageExecutor["networkRecords"]>[0]) { return this.executor(id).networkRecords(options); }
  downloadRecords(id: unknown, options: Parameters<PageExecutor["downloadRecords"]>[0]) { return this.executor(id).downloadRecords(options); }
  /** Host-only: the saved file of a completed download. */
  downloadFile(id: unknown, downloadId: unknown) { return this.executor(id).downloadFile(boundedString(downloadId, 64)); }
  pages(id: unknown) { return this.executor(id).pages(); }
  /** The note for the site a session is on, and for an app that site shows in a frame, each the first time it is there. */
  async siteNote(sessionId: string): Promise<{ siteNote?: { site: string; note: string }; appNote?: { site: string; note: string } }> {
    const { siteNotes } = this, executor = this.executors.get(sessionId);
    if (!siteNotes || !executor) return {};
    const siteNote = siteNotes.take(sessionId, executor.whereabouts()?.url), embedded = executor.embeddedHosts();
    let appNote: { site: string; note: string } | undefined;
    for (const host of siteNotes.due(sessionId, [...embedded.keys()])) {
      if (await executor.framesShown(embedded.get(host)!)) { appNote = siteNotes.take(sessionId, `https://${host}/`); break; }
    }
    return { ...(siteNote ? { siteNote } : {}), ...(appNote ? { appNote } : {}) };
  }
  /** A browser or tab is open for a session, or about to be. One closed while idle counts for nothing here. */
  get busy(): boolean { return this.starts.size > 0 || this.reopening.size > 0 || [...this.sessions.keys()].some(id => !this.opened.get(id)?.closed); }
  list() {
    return [...this.sessions.keys()].map(sessionId => ({ sessionId, state: this.sessions.get(sessionId)!.state, nextCommandId: this.sessions.get(sessionId)!.nextCommandId }));
  }
  /** Called before each use of a session. One whose browser or tab was closed while idle, or whose connection broke, is
   * opened again at its last address (in its own tab when that is still there). `fresh` says the page was loaded anew,
   * so what it held is gone. */
  async ready(id: unknown): Promise<{ reason: "idle" | "connection_lost"; url?: string; fresh: boolean } | undefined> {
    const sessionId = boundedString(id, 120), opened = this.opened.get(sessionId);
    if (!opened || !this.sessions.has(sessionId)) return undefined;
    opened.usedAt = performance.now();
    if (!opened.closed && !opened.connection.signal.aborted) return undefined;
    // One under way at once after the link broke looks only for the session's own tab; this call looks further.
    const early = this.reopening.get(sessionId);
    await early?.catch(() => undefined);
    if (opened.closed || opened.connection.signal.aborted) await (this.reopening.get(sessionId) ?? this.reopen(sessionId, opened, early ? "any_now" : "any"));
    const { reopened } = opened;
    delete opened.reopened;
    return reopened;
  }
  private reopen(sessionId: string, opened: OpenedSession, look: TabSearch): Promise<void> {
    const running = this.openAgain(sessionId, opened, look).finally(() => { this.reopening.delete(sessionId); });
    this.reopening.set(sessionId, running);
    return running;
  }
  private async openAgain(sessionId: string, opened: OpenedSession, look: TabSearch): Promise<void> {
    if (this.closing) throw new EngineError("session_closed");
    const reason = opened.closed ? "idle" as const : "connection_lost" as const;
    const at = opened.closed ?? this.executors.get(sessionId)?.whereabouts();
    const address = at?.url && /^https?:/u.test(at.url) ? at.url : undefined;
    if (!address && !opened.closed) throw new EngineError("connection_lost", undefined, "The browser went away and the page's address is not known; start a new session.");
    const engine = this.sessions.get(sessionId)!;
    if (!opened.closed) await engine.stop("connection_lost").catch(() => undefined);
    const tab = opened.mode === "existing" ? await this.existingTab(at!, look) : undefined;
    const connection = await (tab?.connect ?? opened.connect)().catch(launchFailure);
    const executor = new PageExecutor(connection);
    if (opened.account) executor.keepTo(opened.account);
    if (opened.onEvent) executor.subscribeEvents(opened.onEvent);
    try {
      await executor.start(tab?.kept ? undefined : address, { timeoutMs: opened.timeoutMs, ...(opened.viewport ? { viewport: opened.viewport } : {}), ...(opened.timezone ? { timezone: opened.timezone } : {}) });
      if (opened.signIn) await executor.adoptSignIn(opened.signIn);
      if (this.closing || !this.sessions.has(sessionId)) throw new EngineError("session_closed");
    } catch (error) { await executor.close().catch(() => undefined); throw error; }
    delete opened.signIn;
    this.sessions.set(sessionId, new SessionEngine(sessionId, executor, { nextCommandId: engine.nextCommandId }));
    this.executors.set(sessionId, executor);
    opened.connection = connection; delete opened.closed; opened.usedAt = performance.now();
    opened.reopened = { reason, ...(address ? { url: address } : {}), fresh: tab?.kept !== true };
    this.watchIdle(sessionId);
  }
  /** Where to go on in the operator's browser: the session's own tab while it is still open at the same address, else a
   * new one. The adapter may still be starting again, so a browser that is not there yet is asked for a few seconds. */
  private async existingTab(at: { pageId: string; url?: string }, look: TabSearch): Promise<{ connect: () => Promise<EngineConnection>; kept: boolean }> {
    const tabId = Number(/^tab_(\d+)$/u.exec(at.pageId)?.[1]);
    let last: string | undefined;
    for (const pause of look === "any_now" ? [0] : [0, 1_000, 2_000, 4_000]) {
      if (pause) await new Promise<void>(resolve => { setTimeout(resolve, pause); });
      const status = await this.existingStatus(), browsers = (status.connections ?? [status]).filter(item => item.available && item.instanceId);
      last = status.errorCode;
      const own = browsers.find(item => item.tabs.some(tab => tab.tabId === tabId && !tab.claimed && samePage(tab.url, at.url!)));
      if (look === "own" && !own) continue;
      const browser = own ?? (browsers.length === 1 ? browsers[0] : undefined);
      if (browser) return { kept: own !== undefined, connect: () => this.connectExisting!({ instanceId: browser.instanceId!, ...(browser.connectionId ? { connectionId: browser.connectionId } : {}), ...(own ? { tabId } : {}) }) };
      if (browsers.length > 1) throw new EngineError("connection_lost", undefined, "The tab is gone and more than one browser is connected; call browser.existing.discover and start a new session.");
    }
    throw new EngineError("connection_lost", undefined, `The person's browser is not reachable${last ? ` (${last})` : ""}; the session is kept, so try again once it is.`);
  }
  /** The add-on closes a tab whose session does not come back for it, so a session whose link broke (Chrome's native
   * host restarted) goes back for its tab at once rather than at its next call. */
  private watchLink(sessionId: string, opened: OpenedSession): void {
    if (opened.mode !== "existing" || this.idleMs === undefined) return;
    const { signal } = opened.connection;
    signal.addEventListener("abort", () => {
      if (this.closing || opened.closed || opened.connection.signal !== signal || this.opened.get(sessionId) !== opened || this.reopening.has(sessionId)) return;
      if ((signal.reason as Error | undefined)?.message === "connection_retired") return;
      this.reopen(sessionId, opened, "own").catch(() => undefined);
    }, { once: true });
  }
  private watchIdle(sessionId: string): void {
    const opened = this.opened.get(sessionId), { idleMs } = this;
    if (!opened || idleMs === undefined) return;
    this.watchLink(sessionId, opened);
    clearTimeout(opened.timer);
    const again = (ms: number) => { opened.timer = setTimeout(() => { void check().catch(() => { if (!opened.closed) again(idleMs); }); }, ms); opened.timer.unref(); };
    const check = async () => {
      const engine = this.sessions.get(sessionId), executor = this.executors.get(sessionId);
      if (!engine || !executor || this.closing || opened.closed) return;
      const unused = performance.now() - opened.usedAt;
      if (unused < idleMs) { again(idleMs - unused); return; }
      if (!engine.idle || opened.connection.signal.aborted) { again(idleMs); return; }
      // Something typed and not saved is kept much longer.
      if (unused < idleMs * 8 && await executor.unsaved().catch(() => false)) { again(idleMs); return; }
      if (performance.now() - opened.usedAt < unused || !engine.idle) { again(idleMs); return; }
      // Without a web address (its site was down, say) there is only an empty page to come back to.
      const at = executor.whereabouts() ?? { pageId: "" };
      // A private browser's sign-in goes with it; without it the page would come back signed out. A page that is frozen or
      // asks something gives up its cookies alone, rather than keep its browser for good.
      const signIn = opened.mode === "existing" ? undefined : await executor.signInState().catch(() => executor.signInState(false)).catch(() => null);
      if (signIn === null || performance.now() - opened.usedAt < unused || !engine.idle) { again(idleMs); return; }
      if (signIn) opened.signIn = signIn;
      opened.closed = at;
      opened.connection.leaveShownTabs?.();
      await engine.stop();
    };
    again(idleMs);
  }
  private executor(id: unknown): PageExecutor {
    const executor = this.executors.get(boundedString(id, 120));
    if (!executor) throw new EngineError("session_closed");
    return executor;
  }
  events(id: unknown, listener: (event: EngineSessionEvent) => void): () => void { return this.executor(id).subscribeEvents(listener); }
  frames(id: unknown, listener: (frame: EngineFrame) => void | Promise<void>, options: EngineFrameOptions & { pageId?: string } = {}) { return this.executor(id).subscribeFrames(listener, options); }
  /** Carries a person's sign-in (cookies, local and session storage, IndexedDB) from a sign-in session into a running one. */
  async adoptSignIn(fromId: unknown, toId: unknown): Promise<SignInAdoption> { return this.executor(toId).adoptSignIn(await this.executor(fromId).signInState()); }
  /** Host-only: a running session's sign-in for the host to keep across browser restarts, which drop session cookies
   * and session storage. With `site`, only that site's (and its subdomains') cookies and origins. Never a model tool. */
  async readSignIn(id: unknown, raw: unknown = {}): Promise<SignInState> {
    const args = exactObject(raw ?? {}, ["site"]);
    const state = await this.executor(id).signInState();
    if (args.site === undefined) return state;
    const site = signInSiteName(args.site);
    const onSite = (host: string) => { const name = host.replace(/^\./u, "").toLowerCase(); return name === site || name.endsWith(`.${site}`); };
    const hostOf = (url: string) => { try { return new URL(url).hostname; } catch { return ""; } };
    return { cookies: state.cookies.filter(cookie => typeof cookie.domain === "string" && onSite(cookie.domain)),
      origins: state.origins.filter(origin => onSite(hostOf(origin.origin))),
      ...(state.url && onSite(hostOf(state.url)) ? { url: state.url } : {}) };
  }
  /** Host-only: write a sign-in the host kept (from readSignIn) back into a running session, as adoptSignIn does. */
  async restoreSignIn(id: unknown, raw: unknown): Promise<SignInAdoption> { return this.executor(id).adoptSignIn(keptSignIn(raw)); }
  /** Host-only: forget one site's sign-in, in a running session (`sessionId`) or in a login source's saved state
   * (`sourceId`: its current generation is opened as a sign-in maintenance session, the site forgotten there and the
   * result published as the next generation; sessions already running keep their copies). Counts only. */
  async forgetSite(raw: unknown): Promise<{ cookies: number; origins: number; generation?: string }> {
    const args = exactObject(raw, ["site", "origins", "sourceId", "sessionId"]);
    if ((args.sessionId === undefined) === (args.sourceId === undefined)) throw new EngineError("invalid_arguments");
    if (args.sessionId !== undefined) return this.executor(args.sessionId).forgetSite(args.site, args.origins ?? []);
    if (!this.maintenance) throw new EngineError("unsupported_capability");
    const begun = await this.maintenance.begin(boundedString(args.sourceId, 120), DEFAULT_BROWSER_DISPLAY).catch(launchFailure);
    let counts: { cookies: number; origins: number };
    try { counts = await forgetSiteOnWire(begun.connection.wire, args.site, args.origins ?? []); }
    catch (error) { await begun.connection.close().catch(() => undefined); await begun.finish(false).catch(() => undefined); throw error; }
    await begun.connection.close();
    const published = await begun.finish(true);
    return { ...counts, ...(published ? { generation: published.generation } : {}) };
  }
  /** Operator takeover: model actions fail with operator_control until resume; the page and sign-in state stay. */
  async pause(id: unknown, reason: string): Promise<void> { await this.session(id).pause(reason); }
  resume(id: unknown): void { this.session(id).resume(); }
  async operatorInput(id: unknown, input: EngineOperatorInput, pageId?: string): Promise<void> {
    if (this.session(id).operatorControl === undefined) throw new EngineError("operator_control");
    await this.executor(id).operatorInput(input, pageId);
  }
  async existingStatus():Promise<ExistingDiscovery> {
    if(this.closing)throw new EngineError('session_closed');
    try{if(this.discoverExisting)return await this.discoverExisting();}
    catch(error){return {mode:'existing',available:false,trust:'untrusted_page_content',tabs:[],incomplete:false,errorCode:error instanceof Error&&/^[a-z_]{1,80}$/.test(error.message)?error.message:'adapter_unavailable'};}
    return {mode:'existing',available:false,trust:'untrusted_page_content',tabs:[],incomplete:false,errorCode:'adapter_not_configured'};
  }
  async existingSetup() {
    const status=await this.existingStatus();return {...status,state:status.available?'ready':'not_ready'};
  }
  async select(id: unknown, pageId: unknown) {
    const executor = this.executor(id), page = boundedString(pageId, 120);
    // Selection changes in the session lane, after actions queued before it.
    return this.session(id).observe({ pageId: page, maxBytes: 8192, timeoutMs: 10000, beforeRead: () => executor.directory.select(page) });
  }
  screenshot(id: unknown, options: { pageId?: string; maxBytes?: number; timeoutMs?: number; options?: unknown }) {
    return this.session(id).screenshot(options);
  }
  /** Close a sign-in maintenance session; publish makes its login state the source's new generation. */
  async finishMaintenance(id: unknown, publish: boolean): Promise<{ generation: string } | undefined> {
    const sessionId = boundedString(id, 120), finish = this.maintenanceFinish.get(sessionId);
    if (!finish) throw new EngineError("session_closed");
    this.maintenanceFinish.delete(sessionId);
    try { await this.stop(sessionId); } catch (error) { await finish(false).catch(() => undefined); throw error; }
    return finish(publish);
  }
  async stop(id: unknown): Promise<void> {
    const session = this.session(id);
    await this.reopening.get(session.sessionId)?.catch(() => undefined);
    clearTimeout(this.opened.get(session.sessionId)?.timer); this.opened.delete(session.sessionId);
    await this.sessions.get(session.sessionId)!.stop(); this.sessions.delete(session.sessionId); this.executors.delete(session.sessionId);
    // Stopping a sign-in session any other way abandons that sign-in.
    const finish = this.maintenanceFinish.get(session.sessionId);
    if (finish) { this.maintenanceFinish.delete(session.sessionId); await finish(false); }
  }
  async stopAll(): Promise<void> {
    this.closing = true;
    for (const opened of this.opened.values()) clearTimeout(opened.timer);
    const results: PromiseSettledResult<unknown>[] = await Promise.allSettled([...this.sessions.values()].map(session => session.stop()));
    const abandoned = [...this.maintenanceFinish.values()]; this.maintenanceFinish.clear();
    results.push(...await Promise.allSettled(abandoned.map(finish => finish(false))));
    // A start whose connection never resolves must not hold shutdown forever.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startsSettled = await Promise.race([Promise.allSettled(this.starts).then(() => true),
      new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), EngineHost.START_STOP_BOUND_MS); })]);
    clearTimeout(timer);
    if (!startsSettled || results.some(result => result.status === "rejected")) throw new EngineError("cleanup_uncertain");
    this.sessions.clear(); this.executors.clear();
  }
  close(): Promise<void> { return this.stopAll(); }
}

function samePage(a: string, b: string): boolean {
  try { const [one, other] = [new URL(a), new URL(b)]; return one.origin === other.origin && one.pathname === other.pathname; } catch { return false; }
}

/** A kept sign-in's shape, checked before any of it is written: the host stored it, but it is still outside data. */
function keptSignIn(raw: unknown): SignInState {
  const args = exactObject(raw, ["cookies", "origins", "url"]);
  const list = (value: unknown, max: number): unknown[] => { if (!Array.isArray(value) || value.length > max) throw new EngineError("invalid_arguments"); return value; };
  const record = (value: unknown): Record<string, unknown> => { if (!value || typeof value !== "object" || Array.isArray(value)) throw new EngineError("invalid_arguments"); return value as Record<string, unknown>; };
  const items = (value: unknown): [string, string][] => list(value, 10_000).map(item => {
    if (!Array.isArray(item) || item.length !== 2 || typeof item[0] !== "string" || typeof item[1] !== "string") throw new EngineError("invalid_arguments");
    return [item[0], item[1]];
  });
  const cookies = list(args.cookies, 4096).map(record);
  const origins = list(args.origins ?? [], 32).map(value => {
    const origin = exactObject(value, ["origin", "local", "session", "indexedDb"]);
    let url: URL;
    try { url = new URL(typeof origin.origin === "string" ? origin.origin : ""); } catch { throw new EngineError("invalid_arguments"); }
    if (!["http:", "https:"].includes(url.protocol) || url.origin !== origin.origin) throw new EngineError("invalid_arguments");
    return { origin: url.origin, local: items(origin.local ?? []), session: items(origin.session ?? []), indexedDb: origin.indexedDb === undefined ? {} : record(origin.indexedDb) };
  });
  return { cookies, origins, ...(args.url === undefined ? {} : { url: normalizeEngineUrl(args.url) }) };
}

function parseCollect(raw: unknown): ("console" | "network")[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 2 || raw.some(kind => kind !== "console" && kind !== "network")) throw new EngineError("invalid_arguments");
  return [...new Set(raw as ("console" | "network")[])];
}

/** Browser launch failures keep their phase instead of reading as missing evidence. */
function launchFailure(error: unknown): never {
  if (error instanceof EngineError) throw error;
  const failure = error as { name?: unknown; phase?: unknown; launchPhase?: unknown } | null;
  if (failure?.name === "OwnedBrowserRuntimeError" || failure?.name === "ChromiumLaunchError") {
    const phase = typeof failure.launchPhase === "string" ? failure.launchPhase : typeof failure.phase === "string" ? failure.phase : undefined;
    throw new EngineError("browser_launch_failed", phase);
  }
  if (error instanceof Error && /^[a-z_]{1,80}$/u.test(error.message)) {
    // Chrome's own reason for a refused tab attach, as the tab add-on reported it.
    const reported = (error as Error & { detail?: unknown }).detail;
    const detail = typeof reported === "string" ? reported : undefined;
    throw new EngineError("browser_launch_failed", error.message, detail);
  }
  throw error;
}
