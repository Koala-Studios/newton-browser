import { EngineError, exactObject, boundedString, normalizeEngineUrl, parseEngineTarget, type EngineTarget } from "./command-contract.ts";
import { nameKey } from "./accessible-name.ts";

/** The store or account a session is kept to on one site. The address says which, or, where every account has the same
 * addresses, `target` is the control that shows `name`. */
export type SessionAccount = Readonly<{ url: string; name?: string; target?: EngineTarget }>;

const MOST = 8;
const refuse = (detail: string): EngineError => new EngineError("invalid_arguments", undefined, detail);

/** One account or a list of them; an address alone may be written as text. */
export function parseSessionAccount(raw: unknown): readonly SessionAccount[] {
  const list = Array.isArray(raw) ? raw : [raw];
  if (!list.length || list.length > MOST) throw refuse(`account is a list of 1 to ${MOST} places.`);
  return Object.freeze(list.map(item => {
    const given = typeof item === "string" ? { url: item } : exactObject(item, ["url", "name", "target"]);
    const url = normalizeEngineUrl(given.url), place = placeOf(url)!;
    if (given.name === undefined && given.target === undefined) {
      if (!place.path.length && !place.query.length) throw refuse(`${url} is a whole site and names no account: give the address that has it (https://admin.example.com/store/acme), or name and target, the control that shows the name.`);
      return Object.freeze({ url });
    }
    if (given.name === undefined || given.target === undefined) throw refuse("name and target go together: the account's name as the page shows it, and the control that shows it.");
    const target = parseEngineTarget(given.target), name = nameKey(boundedString(given.name, 200));
    if (target.kind === "ref") throw refuse("account.target must find the control on every page, so it is a selector or a role and name, not a ref.");
    if (!name) throw refuse("account.name is empty.");
    return Object.freeze({ url, name, target });
  }));
}

type Place = Readonly<{ host: string; path: readonly string[]; query: readonly (readonly [string, string])[] }>;
function placeOf(raw: string): Place | undefined {
  let url: URL;
  try { url = new URL(raw); } catch { return undefined; }
  if (!/^https?:$/u.test(url.protocol)) return undefined;
  // Some apps keep their address behind the hash: #/a12/reports.
  const route = /^#!?(\/.*)$/u.exec(url.hash)?.[1] ?? "";
  const parts = `${url.pathname}${route.split("?")[0]}`.split("/").filter(Boolean).map(part => { try { return decodeURIComponent(part).toLowerCase(); } catch { return part.toLowerCase(); } });
  return { host: url.host.replace(/^www\./u, ""), path: parts, query: [...url.searchParams] };
}

const SIGN_IN = /^(?:(?:log|sign)[-_]?(?:in|on|out|off|up)|sso|saml2?|oauth2?|openid|auth|authn|authenticate|authorize|identity|two[-_]?factor|2fa|mfa|otp|challenge|checkpoint|verify|account[-_]?(?:chooser|picker|select))$/u;
const BEFORE_SIGN_IN = /^(?:accounts?|users?|sessions?|admin|identity)$/u;
/** Whether the part at `index` begins a sign-in address (/login, /accounts/login). */
const signInAt = (path: readonly string[], index: number): boolean => SIGN_IN.test(path[index]?.replace(/\.\w+$/u, "") ?? "") || BEFORE_SIGN_IN.test(path[index] ?? "") && SIGN_IN.test(path[index + 1] ?? "");
export const signInAddress = (raw: string | undefined): boolean => { const path = placeOf(raw ?? "")?.path ?? []; return path.some((_part, index) => signInAt(path, index)); };

/** What an address says about where a session is: `free` to act, `elsewhere`, or `ask` the page about these places.
 * `named`: the address names another one, so whatever the page looks like it is no step on the way to signing in. */
export function judgeAddress(raw: string | undefined, accounts: readonly SessionAccount[]): { state: "free" | "elsewhere" | "ask"; accounts: readonly SessionAccount[]; named?: boolean } {
  const at = placeOf(raw ?? ""), here = at ? accounts.filter(account => placeOf(account.url)!.host === at.host) : [];
  // Another site, or a page without an address yet, is not one the session was given an account for.
  if (!at || !here.length) return { state: "free", accounts: [] };
  let named = false;
  for (const account of here) if (!account.target) {
    const own = placeOf(account.url)!;
    if (own.query.length) {
      const given = own.query.map(([key]) => at.query.find(([name]) => name === key)?.[1]);
      if (own.query.every(([, value], index) => given[index] === value)) return { state: "free", accounts: here };
      const told = given.some(value => value !== undefined);
      if (!told && (!at.path.length || signInAddress(raw))) return { state: "free", accounts: here };
      named ||= told;
    }
    else {
      const other = own.path.findIndex((part, index) => at.path[index] !== part);
      // On the way there (the site's front page, its list of stores) or signing in.
      if (other < 0 || at.path.length <= other || signInAt(at.path, other)) return { state: "free", accounts: here };
      named ||= other > 0;
    }
  }
  const shown = here.filter(account => account.target);
  if (shown.length) return { state: "ask", accounts: shown };
  return { state: "elsewhere", accounts: here, named };
}

/** What a control shows: its lines, the initials among its parts, and its labels. */
export type ShownWords = Readonly<{ lines: readonly string[]; initials: readonly string[]; labels: readonly string[] }>;
/** Whether these words are the account's name: a whole line of them, after initials drawn beside it or a heading ("ID: x"),
 * or its label without the control's own name. "Acme | Canada" and "UK Acme" are not "Acme". */
export function showsAccount(words: ShownWords, name: string, control = ""): boolean {
  const key = (value: string) => nameKey(value).toLocaleLowerCase(), wanted = key(name), own = key(control);
  const same = (value: string): boolean => value === wanted || /^[^:]{1,40}:\s*(.+)$/u.exec(value)?.[1] === wanted;
  return words.lines.map(key).some(line => same(line) || words.initials.map(key).some(initials => initials !== "" && line.startsWith(initials) && same(line.slice(initials.length).trim())))
    || words.labels.map(key).some(label => same(label) || own !== "" && label.includes(own) && same(label.replace(own, "").replace(/^[\s,:;·|–—-]+|[\s,:;·|–—-]+$/gu, "")));
}
