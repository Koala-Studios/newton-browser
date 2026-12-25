// Models are trained on other browser tools: Claude's browser and computer tools, Playwright MCP, OpenAI's computer
// tool. Under pressure they write those tools' calls. This file knows those shapes and turns each into this contract's
// words, before argument-normalization.ts makes it exact. A shape whose meaning depends on something neither the call nor
// the session says is left as written, and `correctedCall` says how to write it.
type Value = Record<string, unknown>;
export type Note = (text: string) => void;
export const isObject = (value: unknown): value is Value => !!value && typeof value === "object" && !Array.isArray(value);
const isPoint = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(part => typeof part === "number");
const numbered = (value: Value): boolean => typeof value.x === "number" && typeof value.y === "number";

/** One spelling for a name: no server prefix, words joined by `_`. */
export const plainName = (name: string): string => name.replace(/^mcp__.+?__/u, "").replace(/([a-z])([A-Z])/gu, "$1_$2").replace(/[\s.-]+/gu, "_").toLowerCase().replace(/^(?:newton_)?browser_(?=.)/u, "");

/** Field names this contract or a shape below takes, for the same name written with underscores. */
const CAMEL = new Set(["sessionId", "commandId", "pageId", "timeoutMs", "maxBytes", "afterPrevious", "waitFor", "keepWaiting", "captureId", "clickCount", "snapshotId", "dialogId", "promptText", "previousSnapshotId",
  "recordShape", "fullPage", "sensitiveZones", "urlPattern", "failedOnly", "requestId", "watchId", "endAfterMs", "connectionId", "instanceId", "sourceId",
  "scrollX", "scrollY", "scrollDirection", "scrollAmount", "deltaX", "deltaY", "textGone", "actionSummary", "refId", "maxChars", "onlyErrors", "filePath", "doubleClick", "startRef", "endRef", "startCoordinate", "endCoordinate", "startX", "startY", "endX", "endY"]);
export function camelFields(value: Value, path: string, note: Note): void {
  for (const key of Object.keys(value)) {
    if (!key.includes("_")) continue;
    const camel = key.replace(/_([a-z])/gu, (_all, letter: string) => letter.toUpperCase());
    if (CAMEL.has(camel) && value[camel] === undefined) { value[camel] = value[key]; delete value[key]; note(`${path}${key} → ${path}${camel}`); }
  }
}

/** `{ name, input }`, as batches of tool calls are written, or an action named by `action`: the action itself. */
export function unwrapped(step: Value, path: string, note: Note): Value {
  if (step.kind !== undefined) return step;
  const name = step.name ?? step.tool, input = step.input ?? step.arguments ?? step.args;
  if (typeof name === "string" && isObject(input) && input.kind === undefined && Object.keys(step).length === 2) {
    // The tool named `computer` names its action inside.
    const inner = plainName(name) === "computer" && typeof input.action === "string";
    const { action, ...fields } = input;
    note(`${path}.{${Object.keys(step).join(",")}} → ${path}.kind and its fields`);
    return inner ? { ...fields, kind: action } : { ...input, kind: plainName(name) };
  }
  // `{ click: { target } }`: the kind written as the only key.
  const only = Object.keys(step).length === 1 ? Object.keys(step)[0]! : undefined, fields = only === undefined || ["target", "waitFor", "at"].includes(only) ? undefined : step[only];
  if (isObject(fields) && fields.kind === undefined) { note(`${path}.${only!} → ${path}.kind`); return { ...fields, kind: only }; }
  if (typeof step.action === "string") { const { action, ...fields } = step; note(`${path}.action → ${path}.kind`); return { ...fields, kind: action }; }
  return step;
}

const KEY_KINDS = new Set(["key", "press_key", "key_press", "keypress"]);
const MODIFIER = /^(?:alt|option|opt|control|ctrl|meta|cmd|command|super|win)$/iu;
/** `"ctrl+a"` → ["ctrl", "a"]; a letter under a modifier is the unshifted one, however it was written. */
export function chord(keys: readonly string[]): string[] {
  const parts = keys.flatMap(key => key.length < 2 || !key.includes("+") ? [key] : key.endsWith("++") ? [...key.slice(0, -2).split("+"), "+"] : key.split("+"));
  if (parts.some(part => !part.length)) return [...keys];
  const plain = parts.some(part => MODIFIER.test(part)) && !parts.some(part => /^shift$/iu.test(part));
  return parts.map(part => plain && /^[A-Z]$/u.test(part) ? part.toLowerCase() : part);
}

const FIELD_KINDS: Readonly<Record<string, string>> = { combobox: "select", select: "select", checkbox: "checkbox", radio: "radio" };
/** A form value of a type: a switch for true or false, an option for a list, text for the rest. */
function formValue(field: Value): Value {
  const { type, value, ...rest } = field;
  const on = typeof value === "boolean" ? value : type === "checkbox" || type === "radio" ? value === "true" ? true : value === "false" ? false : undefined : undefined;
  if (on !== undefined) return { ...rest, kind: on ? "check" : "uncheck" };
  return { ...rest, kind: typeof type === "string" ? FIELD_KINDS[type] ?? "fill" : "fill", value: typeof value === "number" ? String(value) : value };
}

const POINTED = /^(?:(?:left_|right_|middle_|double_|triple_)?click(?:_at|_xy)?|mouse_click_xy|mouse_move(?:_xy)?|move|hover|scroll|mouse_wheel|scroll_by)$/u;
const HELD: Readonly<Record<string, string>> = { alt: "Alt", option: "Alt", opt: "Alt", control: "Control", ctrl: "Control", meta: "Meta", cmd: "Meta", command: "Meta", super: "Meta", win: "Meta", windows: "Meta", shift: "Shift", controlormeta: process.platform === "darwin" ? "Meta" : "Control" };
/** Keys held during a click, by the names other tools give them; undefined when one is no modifier. */
function heldKeys(value: unknown): string[] | undefined {
  const parts = (Array.isArray(value) ? value : [value]).flatMap(part => typeof part === "string" ? part.split(/[+\s,]+/u) : [""]).map(part => HELD[part.toLowerCase()]);
  return parts.length && parts.every(part => part !== undefined) ? [...new Set(parts as string[])] : undefined;
}
/** A drag between points of a screenshot: a path, or a start and an end, each a pair or two numbers. */
function dragPath(step: Value): { x: number; y: number }[] | undefined {
  const point = (value: unknown, x?: unknown, y?: unknown) => isPoint(value) ? { x: value[0], y: value[1] } : isObject(value) && numbered(value) ? { x: value.x as number, y: value.y as number } : typeof x === "number" && typeof y === "number" ? { x, y } : undefined;
  const points = Array.isArray(step.path) ? step.path.map(item => point(item))
    : [point(step.startCoordinate ?? step.start ?? step.from, step.startX, step.startY), point(step.coordinate ?? step.endCoordinate ?? step.end ?? step.to, step.endX ?? step.x, step.endY ?? step.y)];
  return points.length > 1 && points.every(item => item !== undefined) ? points as { x: number; y: number }[] : undefined;
}

/** One step in another tool's shape as this contract's step or steps; the caller still makes each exact. `picture` is the
 * latest screenshot of the view, which is the one those tools' points are on. */
export function translated(given: Value, path: string, note: Note, picture?: string): Value[] {
  const step = unwrapped(given, path, note);
  camelFields(step, `${path}.`, note);
  if (step.kind === undefined && typeof step.type === "string") { step.kind = step.type; delete step.type; note(`${path}.type → ${path}.kind`); }
  if (typeof step.kind !== "string") return [step];
  const kind = plainName(step.kind), renamed = (from: string, to: string) => { if (step[from] !== undefined && step[to] === undefined) { step[to] = step[from]; delete step[from]; note(`${path}.${from} → ${path}.${to}`); } };
  for (const [from, to] of [["startRef", "source"], ["startTarget", "source"], ["endRef", "to"], ["endTarget", "to"]] as const) renamed(from, to);
  // What a person reads about the step, beside what names the element.
  const names = ["ref", "selector", "target", "source"].some(key => step[key] !== undefined);
  for (const key of ["actionSummary", ...names ? ["element", "startElement", "endElement"] : []]) if (typeof step[key] === "string") { delete step[key]; note(`${path}.${key} dropped: a description`); }
  if (isObject(step.target) && step.target.kind === undefined && typeof step.target.type === "string") {
    const { type, ...target } = step.target;
    if (type === "ref" || type === "selector" || type === "coordinate") { step.target = target; note(`${path}.target.type dropped: its fields say it`); }
  }
  if (/drag/u.test(kind)) {
    const points = dragPath(step), captureId = step.captureId ?? picture;
    if (points && captureId !== undefined) {
      note(`${path}: a drag along points → captureId and path`);
      return [{ kind: "drag", captureId, path: points, ...(step.waitFor === undefined ? {} : { waitFor: step.waitFor }) }];
    }
  }
  if (/^(?:close_tab|close_page|tab_close|tabs_close)$/u.test(kind) && step.kind !== "close_page") { note(`${path}.kind "${step.kind}" → "close_page"`); step.kind = "close_page"; }
  if (/click/u.test(kind)) for (const key of ["modifiers", "text", "keys", "keypress"]) {
    const held = step[key] === undefined || key !== "modifiers" && step.modifiers !== undefined ? undefined : heldKeys(step[key]);
    if (held && (key !== "modifiers" || JSON.stringify(held) !== JSON.stringify(step[key]))) { note(`${path}.${key} → ${path}.modifiers`); delete step[key]; step.modifiers = held; }
  }
  if (isPoint(step.coordinate) && step.x === undefined && step.y === undefined) { [step.x, step.y] = step.coordinate; delete step.coordinate; note(`${path}.coordinate → ${path}.x and y`); }
  const on = isObject(step.at) && numbered(step.at) && step.captureId === undefined ? step.at : undefined, place = on ?? (isObject(step.target) ? step.target : step);
  if (picture !== undefined && POINTED.test(kind) && numbered(place) && step.captureId === undefined && place.captureId === undefined && step.ref === undefined && step.selector === undefined
    && (!/scroll|wheel/u.test(kind) || place !== step || ["deltaX", "deltaY", "scrollX", "scrollY", "direction", "scrollDirection"].some(key => step[key] !== undefined))) {
    (on ?? step).captureId = picture; note(`${path}: its point is on the latest screenshot, ${picture}`);
  }
  if (typeof step.doubleClick === "boolean" && step.clickCount === undefined) { if (step.doubleClick) step.clickCount = 2; delete step.doubleClick; note(`${path}.doubleClick → ${path}.clickCount`); }
  if ((kind === "type" || kind === "fill") && typeof step.slowly === "boolean") { if (step.slowly) step.kind = "type"; delete step.slowly; note(`${path}.slowly → kind "${String(step.kind)}"`); }
  if (kind === "fill_form" || kind === "fill" && step.fields !== undefined && step.value === undefined) {
    if (!Array.isArray(step.fields) || !step.fields.length || !step.fields.every(isObject)) return [step];
    note(`${path}.fields → one step for each field`);
    // The field's name describes it, beside what finds it.
    return step.fields.map(field => { const { name, ...rest } = formValue(structuredClone(field)); return ["ref", "target", "selector"].some(key => rest[key] !== undefined) || name === undefined ? rest : { ...rest, name }; })
      .flatMap((field, index) => translated(field, `${path}.fields[${index}]`, note, picture));
  }
  if (kind === "form_input" && step.value !== undefined) { const input = formValue(step); note(`${path}.kind "${step.kind}" → "${String(input.kind)}"`); return [input]; }
  if (kind === "handle_dialog" && typeof step.accept === "boolean") {
    const { accept, ...rest } = step;
    note(`${path}.accept → a kind`);
    return [{ ...rest, kind: accept ? "dialog_accept" : "dialog_dismiss" }];
  }
  if (kind === "navigate" && typeof step.url === "string" && /^(?:back|forward|reload)$/u.test(step.url)) { note(`${path}.url "${step.url}" → a kind`); const { url, ...rest } = step; return [{ ...rest, kind: url }]; }
  // `key` names what to press: a key, a chord, or several of them one after another.
  if (KEY_KINDS.has(kind) && step.keys === undefined && step.key === undefined && typeof step.text === "string") {
    const { text, repeat, ...rest } = step, times = repeat === undefined ? 1 : repeat;
    const presses = text === " " ? ["Space"] : String(text).split(/\s+/u).filter(Boolean);
    if (!presses.length || !Number.isInteger(times) || (times as number) < 1 || presses.length * (times as number) > 32) return [step];
    note(`${path}.text → ${path}.keys${presses.length * (times as number) > 1 ? ", one press after another" : ""}`);
    return Array.from({ length: times as number }, () => presses).flat().map(press => ({ ...rest, kind: "press", keys: chord([press]) }));
  }
  if (kind === "scroll" || kind === "mouse_wheel" || kind === "scroll_by") scrollFields(step, path, note, renamed);
  return [step];
}

/** Other tools give a scroll's place as x and y, and how far under other names. */
function scrollFields(step: Value, path: string, note: Note, renamed: (from: string, to: string) => void): void {
  renamed("scrollX", "deltaX"); renamed("scrollY", "deltaY"); renamed("scrollDirection", "direction"); renamed("scrollAmount", "amount");
  const far = step.deltaX !== undefined || step.deltaY !== undefined || step.direction !== undefined;
  const place = isObject(step.target) && Object.keys(step.target).every(key => ["x", "y", "captureId"].includes(key)) ? step.target : step;
  if (!far || !numbered(place) || step.at !== undefined) return;
  const captureId = place.captureId ?? step.captureId;
  // Which picture the point is on is not said: left for the refusal, which says how.
  if (captureId === undefined) return;
  step.at = { captureId, x: place.x, y: place.y };
  if (place === step) { delete step.x; delete step.y; } else delete step.target;
  delete step.captureId;
  note(`${path}.x and y of a scroll → ${path}.at`);
}

const HTML_TAG = "a|button|input|select|textarea|form|label|div|span|li|ul|ol|table|tr|td|th|p|h[1-6]|img|svg|iframe|nav|main|header|footer|section|article|aside|summary|details|dialog|option";
/** A string that can only be a CSS selector: `#id`, `.class`, `[attr]`, or a tag with one of those, a child or a pseudo-class. */
export const CSS_TEXT = new RegExp(`^(?:[#.[]|(?:${HTML_TAG})(?:[#.[:]|\\s*[>+~]\\s*[\\w#.[*]))`, "u");

const TAG_ROLES: Readonly<Record<string, string>> = { a: "link", button: "button", option: "option", summary: "button", h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading" };
/** A Playwright selector that says just what a semantic or CSS target says; one that says more stays as it is. */
export function playwrightTarget(selector: string): Value | undefined {
  const locator = /^(?:page\.)?(getBy(?:Role|Text|Label|Placeholder|Title|AltText|TestId)|locator)\((["'`])([^"'`]*)\2(?:,\s*\{([^{}]*)\})?\)$/u.exec(selector.trim());
  if (locator) {
    const [, by, , given = "", options = ""] = locator, exact = /\bexact:\s*true\b/u.test(options);
    if (by === "locator") return playwrightTarget(given) ?? { kind: "selector", selector: given };
    if (by === "getByTestId") return { kind: "selector", selector: `[data-testid=${JSON.stringify(given)}]` };
    if (by !== "getByRole") return { kind: "semantic", role: "control", name: given, exact };
    // A pattern with nothing to work out is the text itself.
    const [, , quoted, plain] = /\bname:\s*(?:(["'`])(.*?)\1|\/([^/\\^$.*+?()[\]{}|]+)\/i?)/u.exec(options) ?? [];
    if (/\bname:/u.test(options) && quoted === undefined && plain === undefined) return undefined;
    return { kind: "semantic", role: given, name: quoted ?? plain ?? "", exact };
  }
  const text = /^text=(["']?)([^"']+)\1$/u.exec(selector);
  if (text) return { kind: "semantic", role: "control", name: text[2], exact: text[1] !== "" };
  const role = /^role=([a-z]+)(?:\[name=(["'])([^"']+)\2\])?$/u.exec(selector);
  if (role) return { kind: "semantic", role: role[1], name: role[3] ?? "", exact: role[3] !== undefined };
  if (/^css=/u.test(selector)) return { kind: "selector", selector: selector.slice(4) };
  const has = /^([a-z][a-z0-9]*)?(?:\[role=(["']?)([a-z]+)\2\])?:(has-text|text|text-is|contains)\((["'])([^"']+)\5\)$/u.exec(selector);
  const named = has && (has[3] ?? TAG_ROLES[has[1] ?? ""]);
  return has && named ? { kind: "semantic", role: named, name: has[6], exact: has[4] === "text-is" } : undefined;
}

/** An address as a person types it: a host with no scheme. */
export function fullAddress(url: string): string | undefined {
  if (/^(?:localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)(?::\d+)?(?:[/?#]|$)/iu.test(url)) return `http://${url}`;
  return /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/iu.test(url) ? `https://${url}` : undefined;
}

/** Reads by the names other tools give them. */
export const READS: Readonly<Record<string, string>> = { screenshot: "browser.screenshot", take_screenshot: "browser.screenshot", snapshot: "browser.observe", accessibility_snapshot: "browser.observe", read_page: "browser.observe", observe: "browser.observe", find: "browser.observe",
  get_page_text: "browser.document.read", page_text: "browser.document.read", document_read: "browser.document.read", console_messages: "browser.console", read_console_messages: "browser.console", read_console: "browser.console",
  network_requests: "browser.network", read_network_requests: "browser.network", read_network: "browser.network" };

/** The arguments of a read, by other tools' names for them. */
export function readFields(tool: string, args: Value, note: Note): void {
  const renamed = (from: string, to: string) => { if (args[from] !== undefined && args[to] === undefined) { args[to] = args[from]; delete args[from]; note(`${from} → ${to}`); } };
  if (tool === "browser.observe" || tool === "browser.document.read") {
    renamed("maxChars", "maxBytes");
    const named = ["ref", "refId", "selector", "target"].filter(key => args[key] !== undefined);
    if (named.length === 1 && args.scope === undefined) {
      const key = named[0]!, value = args[key];
      args.scope = key === "target" ? value : key === "selector" ? { kind: "selector", selector: value } : value;
      delete args[key]; note(`${key} → scope`);
    }
  }
  if (tool === "browser.observe") {
    if (typeof args.query === "string") { args.query = { text: args.query }; note("query → query.text: part of a control's name, as written"); }
    if (args.filter === "interactive") { delete args.filter; note("filter \"interactive\" dropped: controls are the default"); }
  }
  if (tool === "browser.console") {
    if (typeof args.onlyErrors === "boolean" && args.level === undefined) { if (args.onlyErrors) args.level = "error"; delete args.onlyErrors; note("onlyErrors → level"); }
    if (args.level === "warning") { args.level = "warn"; note("level \"warning\" → \"warn\""); }
  }
  if (tool === "browser.network") renamed("filter", "urlPattern");
  if (tool === "browser.session.start") {
    renamed("accounts", "account");
    if (isObject(args.account)) { args.account = [args.account]; note("account → a list of one"); }
  }
}

const json = (value: unknown): string => JSON.stringify(value);
/** How to write a refused call that names no single action: the exact form, with the call's own values in it. */
export function correctedCall(tool: unknown, args: unknown, lastCapture?: string): string | undefined {
  if (!isObject(args)) return undefined;
  if (tool === "browser.screenshot" && Array.isArray(args.region) && args.region.length === 4 && args.region.every(part => typeof part === "number")) {
    const [x0, y0, x1, y1] = args.region as [number, number, number, number];
    return `To zoom, give clip in page pixels from the top-left of the whole document: ${json({ clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } })} for a page that is not scrolled; add the scroll position to x and y otherwise.`;
  }
  if (tool === "browser.observe" && args.query !== undefined && (args.mode === "geometry" || args.mode === "focus")) return `mode "${args.mode}" takes no query. Find the element first (query alone gives its ref)${args.mode === "geometry" ? `, then ask for its place: ${json({ mode: "geometry", scope: { kind: "ref", ref: "e1" } })}` : ""}.`;
  const command = isObject(args.command) ? args.command : undefined, action = command && isObject(command.action) ? command.action : undefined;
  if (tool !== "browser.act" || !action) return undefined;
  const steps = action.kind === "sequence" && Array.isArray(action.steps) ? action.steps : [action];
  for (const [index, step] of steps.entries()) {
    const said = isObject(step) ? correctedStep(step, lastCapture) : undefined;
    if (said) return steps.length > 1 ? `Step ${index + 1}: ${said}` : said;
  }
  return undefined;
}
function correctedStep(step: Value, lastCapture: string | undefined): string | undefined {
  const kind = typeof step.kind === "string" ? plainName(step.kind) : "";
  const point = isObject(step.at) && numbered(step.at) ? step.at : isObject(step.target) && numbered(step.target) ? step.target : step;
  if (/drag/u.test(kind)) {
    const path = dragPath(step);
    if (path && step.captureId === undefined) return `The points of a drag are read from a screenshot, so it needs that screenshot's captureId: ${json({ kind: "drag", captureId: lastCapture ?? "<captureId>", path })}.`;
  }
  if (/^(?:evaluate|javascript|javascript_tool|javascript_exec|run_code|run_code_unsafe|execute_script|eval)$/u.test(kind)) return "No action runs page script. Read the page with browser.observe, browser.document.read, browser.console or browser.network, and act on it with click, fill and the other kinds.";
  if (/^(?:hold_key|key_down|key_up|left_mouse_down|left_mouse_up|mouse_down|mouse_up)$/u.test(kind)) return "Keys and buttons are not held between steps: press takes a chord, click takes modifiers, and drag takes two elements or a path of points.";
  if (/^(?:tabs|new_tab|open_tab|tabs_create|switch_tab|list_tabs)$/u.test(kind)) return "browser.pages.list shows this session's pages, and command.pageId acts on one of them. For another address side by side, start another session with browser.session.start.";
  if (Object.hasOwn(READS, kind)) return `A read is a call of its own, ${READS[kind]}; for a picture after the last step, give the command observe: "screenshot".`;
  const held = ["modifiers", "text", "keys", "keypress"].find(key => step[key] !== undefined);
  if (held && (kind === "click" || kind === "click_at")) return `modifiers are keys held during the click, from "Alt", "Control", "Meta" and "Shift"; ${held} here names something else.`;
  if (held && (kind === "hover" || kind === "move" || kind === "scroll")) return `No keys are held during a ${kind}: send it without ${held}.`;
  if (numbered(point) && ["click", "click_at", "hover", "move", "scroll", "mouse_click_xy"].includes(kind)) {
    const captureId = step.captureId ?? point.captureId, at = { captureId: captureId ?? lastCapture ?? "<captureId>", x: point.x, y: point.y };
    if (captureId === undefined && step.ref === undefined && (!isObject(step.target) || point !== step)) {
      const given = kind === "scroll" ? point === step.at ? { x: step.x ?? 0, y: step.y ?? 0, at } : { x: step.deltaX ?? 0, y: step.deltaY ?? (step.direction === "up" ? -600 : 600), at } : at;
      return `A point is read from a screenshot, so it needs that screenshot's captureId${lastCapture ? ` (the latest is ${lastCapture})` : ""}: ${json({ kind: kind === "scroll" ? "scroll" : kind === "hover" || kind === "move" ? "move" : "click_at", ...given })}.`;
    }
  }
  if (step.ref === undefined && step.selector === undefined && step.target === undefined && typeof step.element === "string") return `element only describes; name what to act on: ${json({ kind: kind || "click", target: { kind: "ref", ref: "e1" } })}, with a ref from browser.observe.`;
  if (step.repeat !== undefined) return "A command holds 32 steps at most, one press each: send fewer, then the rest in the next command.";
  if (kind === "select" && Array.isArray(step.values) && step.values.length > 1) return "select takes one option: value, its text or value.";
  if (kind === "navigate" && typeof step.url === "string" && !/^[a-z][a-z0-9+.-]*:/iu.test(step.url)) return `navigate needs the whole address: ${json({ kind: "navigate", url: `https://example.com/${step.url.replace(/^\/+/u, "").slice(0, 200)}` })}, with the page's own host.`;
  return undefined;
}
