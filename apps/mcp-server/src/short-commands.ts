// `newton-browser open URL`, `click "Save"`, `find price`: the tools as short commands for a shell, several to a line. Each
// is one or two calls over the bridge, which the first `open` starts. Names follow the other browser command lines, so
// what an agent tries first runs.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { normalizeTarget } from "./argument-normalization.ts";
import { bridgeAnswers, callBridge } from "./socket-bridge.ts";

type Value = Record<string, unknown>;
type Flags = Readonly<Record<string, string | true>>;
const object = (value: unknown): Value => value && typeof value === "object" && !Array.isArray(value) ? value as Value : {};
const list = (value: unknown): Value[] => Array.isArray(value) ? value.map(object) : [];

const VERBS: Readonly<Record<string, string>> = {
  open: "open", start: "open", launch: "open", new: "open",
  goto: "goto", navigate: "goto", nav: "goto", go: "goto", visit: "goto",
  back: "back", "go-back": "back", forward: "forward", "go-forward": "forward", reload: "reload", refresh: "reload",
  click: "click", tap: "click", dblclick: "dblclick", "double-click": "dblclick", rightclick: "rightclick", "right-click": "rightclick", hover: "hover",
  fill: "fill", type: "type", press: "press", key: "press", keypress: "press", select: "select", "select-option": "select", choose: "select",
  check: "check", uncheck: "uncheck", upload: "upload", "set-files": "upload", drag: "drag", scroll: "scroll", mousewheel: "scroll", scrollintoview: "scroll", "scroll-to": "scroll",
  resize: "resize", viewport: "resize", wait: "wait", "wait-for": "wait", waitfor: "wait",
  snapshot: "snapshot", snap: "snapshot", observe: "snapshot", controls: "snapshot", find: "find", search: "find", grep: "find",
  text: "text", read: "text", content: "text", screenshot: "screenshot", console: "console", network: "network", requests: "network", downloads: "downloads",
  tabs: "tabs", "tab-list": "tabs", pages: "tabs", "tab-select": "tab-select", tab: "tab-select", "tab-close": "tab-close",
  "dialog-accept": "dialog-accept", "dialog-dismiss": "dialog-dismiss", sessions: "sessions", close: "close", quit: "close", stop: "close", exit: "close",
  eval: "eval", evaluate: "eval", "tab-new": "tab-new", pdf: "pdf",
};
const BARE = new Set(["submit", "exact", "regex", "fullPage", "full", "screenshot", "snapshot", "text", "gone", "all", "headed", "headless", "errors", "failed"]);
const ROLES = "button|link|textbox|searchbox|combobox|listbox|checkbox|radio|switch|slider|tab|menuitem|option|heading|dialog|control";
const HTML = /^(?:a|article|aside|body|button|canvas|details|dialog|div|fieldset|footer|form|h[1-6]|header|iframe|img|input|label|li|main|nav|ol|option|p|section|select|span|summary|svg|table|tbody|td|textarea|th|tr|ul|video)$/u;
/** An address or a page's file, not a session's page. */
const PAGE = /^(?:https?:|file:|localhost\b|~?\.{0,2}\/)|\.html?(?:$|[?#])|^[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:[:/?#]|$)/iu;

export const SHORT_USAGE = [
  "  newton-browser open <address> [-s NAME]    then, in any order, several to a line with ; or &&:",
  "  click|dblclick|hover|check|uncheck <target>   fill <target> <text> [--submit]   select <target> <option>   type <text>   press Enter|Control+a",
  "  goto <address>   back   forward   reload   scroll down|up|<target>|<x> <y>   resize <w> <h>   upload <target> <file>...   drag <from> <to>",
  "  snapshot [target]   find <text|/regex/i>   text [target]   screenshot [target] [--full-page]   wait <ms|text|settled> [--gone]",
  "  tabs   tab-select <n>   tab-close <n>   dialog-accept [text]   dialog-dismiss   console   network   downloads   sessions   close",
  "A target is a ref from snapshot or find (e12), the words on it (\"Save\"), button \"Save\", a CSS selector, or getByRole(…).",
  "Steps wait for their target, and what you read next waits for what they set off. --screenshot, --snapshot or --text on a step reads right after it.",
  "-s NAME (or NEWTON_BROWSER_SESSION) keeps sessions apart; pictures go to --out DIRECTORY.",
].join("\n");

/** How much of the page's text a snapshot shows. */
const SNAPSHOT_TEXT = 3_000;
const failure = (code: string, detail: string): Error & { code: string } => Object.assign(new Error(`${code}: ${detail}`), { code });

/** Whether these arguments are a short command, given anywhere after a leading -s. */
export function isShortCommand(args: readonly string[]): boolean {
  const { words } = parse(args), verb = VERBS[words[0]?.toLowerCase() ?? ""];
  if (!verb || words.slice(1).some(word => /^\s*\{/u.test(word))) return false;
  return verb !== "screenshot" || !args.some(arg => /^--(?:session-id|width)/u.test(arg)) && !words.slice(1).some(word => PAGE.test(word) || fs.existsSync(word));
}

export function parse(args: readonly string[]): { words: string[]; flags: Flags; session?: string } {
  const words: string[] = [], flags: Record<string, string | true> = {};
  let session: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!, short = /^(?:-s|--session)(?:=(.+))?$/u.exec(arg);
    if (short) { session = short[1] ?? args[++index]; continue; }
    const [, name, written] = /^--([a-zA-Z][\w-]*)(?:=([\s\S]*))?$/u.exec(arg) ?? [];
    if (!name) { words.push(arg); continue; }
    const key = name.replace(/-([a-z])/gu, (_all, letter: string) => letter.toUpperCase());
    flags[key] = written ?? (BARE.has(key) || args[index + 1] === undefined || args[index + 1]!.startsWith("--") ? true : args[++index]!);
  }
  return { words, flags, ...(session === undefined ? {} : { session }) };
}

/** What a target written for a shell means: a ref, a locator, `button "Save"`, a selector, or the words on a control. */
export function shortTarget(text: string, exact = false): unknown {
  const written = normalizeTarget(text.trim(), "target", () => undefined);
  if (typeof written !== "string") return written;
  const role = new RegExp(`^(${ROLES})(?:\\s*[:=]\\s*|\\s+)(["']?)(.+)\\2$`, "iu").exec(written);
  if (role) return { kind: "semantic", role: role[1]!.toLowerCase(), name: role[3], exact };
  // Sites draw theirs as often as they use the element.
  if (/^dialog$/iu.test(written)) return { kind: "semantic", role: "dialog", name: "", exact: false };
  if (HTML.test(written) || /^[a-z][\w-]*(?:[#.[:][\w-]|\s*>)/u.test(written)) return { kind: "selector", selector: written };
  return { kind: "semantic", role: "control", name: written.replace(/^(["'])(.*)\1$/u, "$2"), exact };
}

const pattern = (text: string, flags: Flags): RegExp => {
  const written = /^\/(.+)\/([imsu]*)$/u.exec(text);
  // Alternatives written for grep.
  try { return written ? new RegExp(written[1]!, written[2] || "i") : new RegExp(flags.regex || text.includes("\\|") ? text.replaceAll("\\|", "|") : text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "i"); }
  catch { throw failure("find_invalid_pattern", text.slice(0, 80)); }
};

/** One control to a line: `e12 button "Save" disabled (dialog "Cookies")`. */
export function controlLine(node: Value): string {
  const { ref, role, name, context, recordId: _record, kind: _kind, href, ...rest } = node;
  const facts = Object.entries(rest).flatMap(([key, value]) => value === true ? [key] : value === false || value === undefined || value === "" || typeof value === "object" ? [] : [`${key}=${JSON.stringify(value)}`]);
  const within = list(context).map(item => `${String(item.role)}${item.name ? ` ${JSON.stringify(item.name)}` : ""}`).join(" > ");
  return [ref, role, name ? JSON.stringify(name) : "", ...facts, href ? `→ ${String(href).slice(0, 160)}` : "", within ? `(${within})` : ""].filter(Boolean).join(" ");
}

export async function runShortCommand(args: readonly string[], options: { directory: string; entry: string; write(line: string): void }): Promise<boolean> {
  const { words, flags, session: given } = parse(args), { directory, write } = options;
  const verb = VERBS[words[0]!.toLowerCase()]!, rest = words.slice(1), name = given ?? process.env.NEWTON_BROWSER_SESSION ?? "default";
  if (!/^[\w.-]{1,60}$/u.test(name)) throw failure("session_name_invalid", "letters, digits, . _ and - only");
  const need = (index: number, what: string): string => { const word = rest[index]; if (word === undefined) throw failure("argument_missing", `${words[0]} needs ${what}`); return word; };
  if (verb === "eval") throw failure("unsupported_capability", "Newton Browser runs no page scripts; read with snapshot, find or text");
  if (verb === "tab-new") throw failure("unsupported_capability", "a session opens no tabs of its own; open another one: newton-browser open <address> -s NAME");
  if (verb === "pdf") throw failure("unsupported_capability", "newton-browser shots <address> --pdf makes one");

  const out = path.resolve(typeof flags.out === "string" ? flags.out : path.join(directory, "bridge-images"));
  const call = async (tool: string, input: Value): Promise<Value> => {
    const { output, isError } = await callBridge({ directory, tool, args: input, out });
    if (isError) throw failure(String(output.errorCode ?? "call_failed"), String(output.detail ?? output.message ?? JSON.stringify(output)).slice(0, 600));
    return output;
  };
  const names = path.join(directory, "session-names"), file = path.join(names, name);
  const running = async () => list((await call("browser.sessions.list", {})).sessions);
  const named = (): string | undefined => { try { return fs.readFileSync(file, "utf8").trim() || undefined; } catch { return undefined; } };
  const pictures = (output: Value) => { for (const image of list(output.images)) write(`picture ${String(image.path)}`); };
  const heading = (observation: Value) => {
    if (observation.url) write(`page ${String(observation.url)}${observation.title ? ` ${JSON.stringify(observation.title)}` : ""}`);
    if (observation.loading) write("still loading");
    if (observation.cover) write(`covered by ${JSON.stringify(object(observation.cover).text)}`);
    const dialog = object(observation.dialog);
    if (dialog.message !== undefined || dialog.dialogId !== undefined) write(`dialog ${JSON.stringify(dialog.message ?? "")}: dialog-accept or dialog-dismiss`);
  };

  if (verb === "open") {
    await startBridge(directory, options.entry);
    const held = named(), taken = held !== undefined && (await running()).some(item => item.sessionId === held);
    // A name its worker gave is that worker's: opening again goes on in its session. An unnamed one may be another's.
    if (taken && name !== "default") {
      const address = need(0, "an address"); write(`session ${name}, already open`);
      return runShortCommand(["goto", address, "-s", name, "--snapshot"], options);
    }
    const { out: _out, browser: _browser, headed: _headed, headless: _headless, screenshot: pictured, snapshot: _snapshot, text: texted, fullPage, full, scale, ...extra } = flags;
    const started = await call("browser.session.start", { url: need(0, "an address"), ...extra });
    const id = String(started.sessionId);
    if (!taken) { fs.mkdirSync(names, { recursive: true, mode: 0o700 }); fs.writeFileSync(file, `${id}\n`, { mode: 0o600 }); }
    write(taken ? `session ${id}. A session named ${name} is already open: add -s ${id} to each command for this one` : `session ${name}`);
    const observation = object(started.observation);
    heading(observation);
    for (const node of list(observation.nodes).slice(0, 40)) write(controlLine(node));
    if (list(observation.nodes).length > 40 || observation.state === "incomplete") write("more: snapshot, find or text");
    if (texted) write(String(object((await call("browser.document.read", { sessionId: id, maxBytes: 65_536 })).observation).text ?? ""));
    if (pictured) pictures(await call("browser.screenshot", { sessionId: id, ...(fullPage || full ? { fullPage: true } : {}), ...(typeof scale === "string" ? { scale: Number(scale) } : {}) }));
    if (started.siteNote) write(`siteNote ${typeof started.siteNote === "string" ? started.siteNote : JSON.stringify(started.siteNote)}`);
    return true;
  }
  // Nothing serves the sessions: none is open.
  const open = await bridgeAnswers(directory) ? await running() : [], sessionId = [named(), name].find(id => open.some(item => item.sessionId === id));
  if (verb === "sessions") { for (const item of open) write(`${String(item.sessionId)} ${String(item.state)}`); if (!open.length) write("none open"); return true; }
  if (verb === "close" && flags.all) throw failure("unsupported_capability", "close stops one session, as others may belong to other workers: close -s NAME");
  if (!sessionId) throw failure("session_not_open", `no session named ${name}; start one: newton-browser open <address>${given ? ` -s ${name}` : ""}`);
  if (verb === "close") { await call("browser.session.stop", { sessionId }); if (named() === sessionId) fs.rmSync(file, { force: true }); write("closed"); return true; }

  const snapshot = async (scope?: unknown) => {
    const read = object((await call("browser.observe", { sessionId, maxBytes: 65_536, ...(scope ? { scope } : {}) })).observation);
    heading(read);
    for (const node of list(read.nodes)) write(controlLine(node));
    if (read.state === "incomplete") write(`cut short (${String(read.incompleteReason)}): name a part, or find`);
  };
  const documentText = async (scope?: unknown): Promise<{ text: string; read: Value }> => {
    const read = object((await call("browser.document.read", { sessionId, maxBytes: 65_536, ...(scope ? { scope } : {}) })).observation);
    return { text: String(read.text ?? ""), read };
  };
  const pageText = async (scope?: unknown) => {
    const { text } = await documentText(scope), cut = text.length > SNAPSHOT_TEXT;
    if (text.trim()) write(`text:\n${cut ? text.slice(0, SNAPSHOT_TEXT) : text}${cut ? "\n… more: text, or find" : ""}`);
  };
  const picture = async () => { pictures(await call("browser.screenshot", { sessionId, ...(flags.fullPage || flags.full ? { fullPage: true } : {}), ...(typeof flags.scale === "string" ? { scale: Number(flags.scale) } : {}) })); };
  const act = async (make: (exact: boolean) => Value, pageId?: string): Promise<boolean> => {
    // A part of a name finds the control that has it whole first.
    const commandId = Number((await running()).find(item => item.sessionId === sessionId)?.nextCommandId);
    const { output } = await callBridge({ directory, tool: "browser.act", out, args: { sessionId, command: { commandId, action: make(flags.exact === true), observe: flags.screenshot ? "screenshot" : "none", ...(pageId ? { pageId } : {}), ...(typeof flags.timeout === "string" ? { timeoutMs: Number(flags.timeout) } : {}) } } });
    const steps = list(output.steps), told = steps.at(-1) ?? {}, done = output.reason === "completed";
    write(done ? "done" : `error ${String(output.errorCode ?? output.reason)}: ${String(output.detail ?? "")}${output.dispatch && output.dispatch !== "not_started" ? " The page got the input: look before trying again." : ""}`);
    const hit = object(told.hit), going = object(told.navigation), seen = object(told.seen);
    if (hit.role) write(`hit ${String(hit.role)} ${JSON.stringify(hit.name ?? "")}`);
    if (going.url) write(`${going.inFrame ? "a frame opens" : "opens"} ${String(going.url)}`);
    if (told.waitedMs) write(`waited ${Number(told.waitedMs) / 1000} s for it`);
    if (told.list) write('its options open outside the page: select <target> "<option>"');
    if (told.endedEarly) write(String(told.endedEarly));
    if (seen.text || seen.nearest) write(`page shows ${JSON.stringify(seen.nearest ?? seen.text)}`);
    for (const page of list(object(output.observation).newPages)) write(`new tab ${String(page.url ?? page.pageId)}`);
    if (Array.isArray(output.candidates)) for (const node of list(output.candidates)) write(controlLine(node));
    pictures(output);
    if (done && flags.snapshot) { await snapshot(); await pageText(); }
    if (done && flags.text) write((await documentText()).text);
    return done;
  };
  const at = (index: number) => { const text = need(index, "a target"); return (exact: boolean) => shortTarget(text, exact); };
  const waitFor = flags.waitFor ?? flags.wait, after = typeof waitFor === "string" ? { waitFor: { text: waitFor } } : {};

  switch (verb) {
    case "goto": return act(() => ({ kind: "navigate", url: need(0, "an address"), ...after }));
    case "back": case "forward": case "reload": return act(() => ({ kind: verb }));
    case "click": case "dblclick": case "rightclick": {
      const button = verb === "rightclick" ? "right" : typeof flags.button === "string" ? flags.button : rest[1] === "right" || rest[1] === "middle" ? rest[1] : undefined, target = at(0);
      return act(exact => ({ kind: "click", target: target(exact), ...(button ? { button } : {}), ...(verb === "dblclick" ? { clickCount: 2 } : {}), ...after }));
    }
    case "hover": case "check": case "uncheck": { const target = at(0); return act(exact => ({ kind: verb, target: target(exact) })); }
    case "fill": {
      const target = at(0), value = rest.slice(1).join(" "); need(1, "a text");
      return act(exact => flags.submit ? { kind: "sequence", steps: [{ kind: "fill", target: target(exact), value }, { kind: "press", keys: ["Enter"] }] } : { kind: "fill", target: target(exact), value });
    }
    case "type": {
      need(0, "a text");
      if (rest.length > 1 && /^@?e\d+$/u.test(rest[0]!)) { const target = at(0); return act(exact => ({ kind: "type", target: target(exact), value: rest.slice(1).join(" ") })); }
      const step = { kind: "press", text: rest.join(" ") };
      return act(() => flags.submit ? { kind: "sequence", steps: [step, { kind: "press", keys: ["Enter"] }] } : step);
    }
    case "press": {
      const last = need(rest.length > 1 ? 1 : 0, "a key"), keys = last === "+" ? ["+"] : last.split("+").map(key => ({ ctrl: "Control", control: "Control", cmd: "Meta", command: "Meta", alt: "Alt", shift: "Shift", esc: "Escape", return: "Enter" })[key.toLowerCase()] ?? key);
      const target = rest.length > 1 ? at(0) : undefined;
      return act(exact => ({ kind: "press", ...(target ? { target: target(exact) } : {}), keys }));
    }
    case "select": { const target = at(0), value = need(1, "an option"); return act(exact => ({ kind: "select", target: target(exact), value })); }
    case "upload": { const target = at(0); need(1, "a file"); return act(exact => ({ kind: "set_files", target: target(exact), files: rest.slice(1).map(one => path.resolve(one)) })); }
    case "drag": { const from = at(0), to = at(1); return act(exact => ({ kind: "drag", target: from(exact), to: to(exact) })); }
    case "resize": return act(() => ({ kind: "resize", width: Number(need(0, "a width")), height: Number(rest[1] ?? 900) }));
    case "scroll": {
      const [first, second] = rest, amount = Number(second ?? 600), way = ({ down: [0, amount], up: [0, -amount], right: [amount, 0], left: [-amount, 0] } as Record<string, number[]>)[first ?? "down"]
        ?? (/^-?\d+$/u.test(first ?? "") ? second === undefined ? [0, Number(first)] : [Number(first), Number(second)] : undefined);
      if (way) return act(() => ({ kind: "scroll", x: way[0], y: way[1] }));
      const target = at(0); return act(exact => ({ kind: "scroll", target: target(exact) }));
    }
    case "wait": {
      const what = rest.join(" ") || "settled";
      return act(() => /^\d+$/u.test(what) ? { kind: "wait_for", ms: Number(what) } : /^(?:settled|load|networkidle|idle)$/u.test(what) ? { kind: "wait_for", state: "settled" }
        : /^@?e\d+$/u.test(what) ? { kind: "wait_for", target: shortTarget(what), state: flags.gone ? "hidden" : "visible" } : { kind: "wait_for", text: what, ...(flags.gone ? { state: "hidden" } : {}) });
    }
    case "snapshot": {
      const scope = rest[0] ? shortTarget(rest[0]) : undefined;
      await snapshot(scope); await pageText(scope); return true;
    }
    case "text": {
      const { text, read } = await documentText(rest[0] ? shortTarget(rest[0]) : undefined); heading(read); write(text);
      if (read.state === "incomplete") write("cut short: name a part, or find"); return true;
    }
    case "find": {
      const wanted = pattern(need(0, "a text"), flags), most = Number(flags.limit ?? 40);
      const read = object((await call("browser.observe", { sessionId, maxBytes: 65_536 })).observation), lines = list(read.nodes).map(controlLine).filter(line => wanted.test(line));
      const first = await documentText();
      let text = first.text, cursor = first.read.cursor;
      for (let more = 0; typeof cursor === "string" && more < 4; more++) { const next = object((await call("browser.document.continue", { sessionId, cursor, maxBytes: 65_536 })).observation); text += `\n${String(next.text ?? "")}`; cursor = next.cursor; }
      const shown = text.split("\n"), near = new Set(shown.flatMap((line, index) => wanted.test(line) ? [index - 1, index, index + 1] : []));
      const told = [...near].sort((a, b) => a - b).filter(index => shown[index]?.trim()).map(index => `  ${shown[index]!.trim().slice(0, 300)}`);
      heading(read);
      for (const line of lines.slice(0, most)) write(line);
      if (told.length) write("text:"); for (const line of told.slice(0, most)) write(line);
      // A read of the page has only some of what a long closed list offers.
      const offers = await Promise.all(list(read.nodes).filter(node => node.role === "combobox" && node.ref).slice(0, 8).map(async box => {
        const inside = object((await call("browser.observe", { sessionId, scope: { kind: "ref", ref: box.ref }, maxBytes: 65_536 }).catch(() => ({} as Value))).observation);
        return { box, options: list(inside.nodes).filter(node => node.role === "option" && wanted.test(String(node.name))).map(node => JSON.stringify(node.name)) };
      }));
      for (const { box, options } of offers) {
        if (!options.length || options.every(option => lines.some(line => line.includes(option)))) continue;
        write(`${controlLine(box)} offers:`); for (const option of options.slice(0, most)) write(`  ${option}`);
        if (options.length > most) write(`  and ${options.length - most} more`);
        lines.push(...options);
      }
      if (!lines.length && !told.length) write(`nothing on the page has ${wanted}`);
      else if (lines.length > most || told.length > most) write("more: --limit 200, or a narrower text");
      return lines.length + told.length > 0;
    }
    case "screenshot": {
      if (rest[0]) { const target = at(0); if (!await act(exact => ({ kind: "scroll", target: target(exact) }))) return false; }
      await picture(); return true;
    }
    case "tabs": case "tab-select": case "tab-close": {
      const pages = list((await call("browser.pages.list", { sessionId })).pages);
      if (verb === "tabs") { pages.forEach((page, index) => write(`${index}${page.selected ? " *" : ""} ${String(page.url ?? "")} ${JSON.stringify(page.title ?? "")}`)); return true; }
      const page = pages[Number(need(0, "a tab's number from tabs"))]?.pageId;
      if (!page) throw failure("tab_not_found", "tabs lists them");
      if (verb === "tab-close") return act(() => ({ kind: "close_page" }), String(page));
      await call("browser.page.select", { sessionId, pageId: page }); write("done"); return true;
    }
    case "dialog-accept": case "dialog-dismiss": {
      const dialog = object(object((await call("browser.observe", { sessionId })).observation).dialog);
      if (!dialog.dialogId) throw failure("dialog_not_open", "no dialog asks anything");
      return act(() => ({ kind: verb.replace("-", "_"), dialogId: dialog.dialogId, ...(verb === "dialog-accept" && rest.length ? { promptText: rest.join(" ") } : {}) }));
    }
    default: {
      const input = verb === "console" ? { sessionId, ...(flags.errors ? { level: "error" } : {}) } : verb === "network" ? { sessionId, ...(flags.failed ? { failedOnly: true } : {}) } : { sessionId };
      write(JSON.stringify(await call(`browser.${verb}`, input))); return true;
    }
  }
}

/** Starts the bridge when none answers. It ends by itself once it has had no session for ten minutes. */
async function startBridge(directory: string, entry: string): Promise<void> {
  if (await bridgeAnswers(directory)) return;
  const child = spawn(process.execPath, [entry, "bridge", "--idle-exit"], { detached: true, stdio: "ignore" });
  child.unref();
  for (const until = performance.now() + 10_000; performance.now() < until;) {
    await new Promise(resolve => { setTimeout(resolve, 40); });
    if (await bridgeAnswers(directory)) return;
  }
  throw failure("bridge_not_started", "run newton-browser bridge to see why");
}
