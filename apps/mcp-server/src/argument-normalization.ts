// Agents often write a call in a shape close to the contract but not exact: a wait's element on
// the action itself, a select's `label`, `timeoutMs` beside the command. Each rewrite here has
// exactly one meaning; the strict parser still checks the result, so conflicting or ambiguous
// input is refused as before. Every rewrite is reported back so the agent learns the exact form.
import { ENGINE_WAIT_STATES, receiptBytes } from "@newton-browser/core";
import { camelFields, chord, CSS_TEXT, fullAddress, isObject, plainName, playwrightTarget, readFields, READS, translated } from "./guessed-shapes.ts";

type Value = Record<string, unknown>;
const ACTION_KINDS = new Set(["fill", "type", "clear", "edit", "click", "check", "uncheck", "hover", "drag", "click_at", "move", "select", "press", "close_page", "scroll", "navigate", "back", "forward",
  "reload", "wait_for", "dialog_accept", "dialog_dismiss", "resize", "set_files", "sequence"]);
const WAIT_STATES = new Set<string>(ENGINE_WAIT_STATES);
const WAIT_FIELDS = ["target", "state", "url", "title", "text", "value", "timeoutMs", "ms", "keepWaiting"] as string[];
const COMMAND_FIELDS = ["commandId", "pageId", "action", "timeoutMs", "observe", "maxBytes", "afterPrevious"] as const;
const REF = /^e\d{1,9}$/u;
/** Actions whose own `waitFor` waits after them; any other action followed by a wait becomes a sequence. */
const WAITING_KINDS = new Set(["click", "hover", "drag", "click_at", "move"]);
const MAX_STEPS = 32;
const MIN_OUTPUT_BYTES = 2048;
const MAX_TIMEOUT_MS = 120_000;
const MAX_READ_BYTES = 65_536;
/** What a command needs beside its pauses, and the longest pause that leaves its answer time to come. */
const COMMAND_ROOM_MS = 10_000, LONGEST_PAUSE_MS = 115_000;
const DRAG_KINDS = new Set(["drag_and_drop", "dragAndDrop", "drag_drop", "drag_to"]);
const MAX_NOTES = 8;
/** Other tools' names for the same action. */
const KIND_ALIASES: Readonly<Record<string, string>> = {
  goto: "navigate", go_to: "navigate", open: "navigate", open_url: "navigate", visit: "navigate", go_back: "back", go_forward: "forward", navigate_back: "back", navigate_forward: "forward", refresh: "reload",
  tap: "click", left_click: "click", input: "fill", set_value: "fill", type_text: "type", insert_text: "type", select_option: "select", choose: "select",
  key: "press", press_key: "press", keypress: "press", key_press: "press", upload: "set_files", upload_file: "set_files", upload_files: "set_files", set_input_files: "set_files", file_upload: "set_files",
  wait: "wait_for", waitfor: "wait_for", wait_until: "wait_for", wait_for_timeout: "wait_for", wait_for_url: "wait_for", wait_for_selector: "wait_for", wait_for_text: "wait_for", scroll_by: "scroll", mouse_wheel: "scroll", mouse_move: "move", set_viewport: "resize", resize_window: "resize", accept_dialog: "dialog_accept", dismiss_dialog: "dialog_dismiss",
  batch: "sequence", steps: "sequence", actions: "sequence", tick: "check", untick: "uncheck", sleep: "wait_for", pause: "wait_for",
  scroll_into_view: "scroll", scroll_into_view_if_needed: "scroll", scroll_to: "scroll", scroll_to_element: "scroll",
};
/** Waits for the page itself, by other tools' names. */
const SETTLE_KINDS = new Set(["wait_for_load", "wait_for_load_state", "wait_for_navigation", "wait_for_network_idle", "wait_for_idle", "wait_for_settled", "settle"]);
const SETTLE_STATES = new Set(["load", "loaded", "complete", "ready", "idle", "networkidle", "network_idle", "networkidle0", "networkidle2", "domcontentloaded", "stable", "still"]);
/** Names that also say which button or how many clicks. */
const CLICK_ALIASES: Readonly<Record<string, Value>> = { double_click: { clickCount: 2 }, doubleclick: { clickCount: 2 }, dblclick: { clickCount: 2 }, triple_click: { clickCount: 3 },
  right_click: { button: "right" }, rightclick: { button: "right" }, context_click: { button: "right" }, middle_click: { button: "middle" } };
const TARGET_KINDS = new Set(["fill", "type", "clear", "edit", "click", "check", "uncheck", "hover", "drag", "select", "press", "scroll", "set_files"]);
const SCROLL_STEP = 600;

/** `tool` is set when the call can only mean another tool (browser.command carrying an action means browser.act). */
export type NormalizedArguments = { args: unknown; normalized: string[]; tool?: string };

/** Rewrites unambiguous near-miss arguments of one tool call into the exact contract shape. */
export function normalizeToolArguments(tool: unknown, raw: unknown, picture?: string): NormalizedArguments {
  if (!isObject(raw)) return { args: raw, normalized: [] };
  const notes: string[] = [];
  const note = (text: string) => { if (notes.length < MAX_NOTES) notes.push(text); };
  const args: Value = structuredClone(raw);
  // browser.command only gets or cancels a command; one carrying an action can only mean: run it.
  if (tool === "browser.command" && args.cancel === undefined && (isObject(args.command) || isObject(args.action))) {
    const payload = isObject(args.command) ? args.command : args.action as Value;
    // A payload holding an action is the command; any other is the action itself.
    const command: Value = payload.action === undefined ? { action: payload } : { ...payload };
    if (command.commandId === undefined && args.commandId !== undefined) command.commandId = args.commandId;
    const act: Value = { sessionId: args.sessionId, command };
    for (const key of Object.keys(args)) if (!["sessionId", "commandId", "command", "action"].includes(key)) act[key] = args[key];
    note("browser.command with an action → browser.act");
    normalizeAct(act, note, picture);
    return { args: act, normalized: notes, tool: "browser.act" };
  }
  camelFields(args, "", note);
  if (tool === "browser.act") normalizeAct(args, note, picture);
  else {
    readFields(String(tool), args, note);
    for (const key of ["timeoutMs", "maxBytes", "limit"]) numeric(args, key, key, note);
    if (tool === "browser.observe" || tool === "browser.document.read" || tool === "browser.document.continue") atMost(args, "maxBytes", MAX_READ_BYTES, "maxBytes", note);
    // An owned browser without a sourceId has no one's sign-ins to begin with.
    if (tool === "browser.session.start" && args.clean === true && args.sourceId === undefined && (args.mode === undefined || args.mode === "owned")) { delete args.clean; note("clean dropped: a session without sourceId starts clean"); }
    if (tool === "browser.session.start") for (const [holder, path] of [[args, "url"], [args.target, "target.url"]] as const) if (isObject(holder)) address(holder, path, note);
    // A read scope names its container like an action target.
    if (args.scope !== undefined && (tool === "browser.observe" || tool === "browser.document.read")) args.scope = normalizeTarget(args.scope, "scope", note);
  }
  return { args, normalized: notes };
}

function normalizeAct(args: Value, note: (text: string) => void, picture?: string): void {
  // The list of steps, or an action's own fields, written beside the session.
  if (args.command === undefined && args.action === undefined) {
    const list = ["steps", "actions"].find(key => Array.isArray(args[key]));
    if (list) { args.action = args[list]; delete args[list]; note(`${list} → command.action`); }
  }
  if (args.command === undefined) ownFields(args, ["sessionId", ...COMMAND_FIELDS], "action", note);
  // `{ sessionId, commandId, action }`: the command written without its wrapper.
  if (args.command === undefined && args.action !== undefined) {
    const command: Value = {};
    for (const key of COMMAND_FIELDS) if (args[key] !== undefined) { command[key] = args[key]; delete args[key]; }
    args.command = command;
    note("command fields → command");
  }
  if (!isObject(args.command)) return;
  camelFields(args.command, "command.", note);
  // A sequence's steps written on the command itself.
  for (const key of ["steps", "actions"]) if (args.command.action === undefined && Array.isArray(args.command[key])) { args.command.action = { kind: "sequence", steps: args.command[key] }; delete args.command[key]; note(`command.${key} → a sequence`); }
  ownFields(args.command, COMMAND_FIELDS, "command.action", note);
  // The action, or its whole object, sent as JSON text.
  if (typeof args.command.action === "string" && /^\s*[[{]/u.test(args.command.action)) {
    try { const parsed: unknown = JSON.parse(args.command.action); if (parsed && typeof parsed === "object") { args.command.action = parsed; note("action JSON text → an object"); } } catch { /* the strict check refuses it */ }
  }
  if (Array.isArray(args.command.action)) { args.command.action = { kind: "sequence", steps: args.command.action }; note("action list → sequence"); }
  const command = args.command;
  // Command options written beside `command` instead of inside it.
  for (const key of COMMAND_FIELDS) {
    if (key === "action" || args[key] === undefined || command[key] !== undefined) continue;
    command[key] = args[key]; delete args[key];
    note(`${key} → command.${key}`);
  }
  for (const key of ["commandId", "timeoutMs", "maxBytes"]) numeric(command, key, `command.${key}`, note);
  // What comes back, by another tool's name for it.
  if (isObject(command.observe) && typeof command.observe.kind === "string" && !["screenshot", "document"].includes(command.observe.kind) && Object.keys(command.observe).length === 1) { command.observe = command.observe.kind; note(`command.observe.kind → command.observe`); }
  const back = typeof command.observe === "string" ? { interactive: "local", controls: "local", image: "screenshot", picture: "screenshot", off: "none" }[command.observe] : command.observe === false ? "none" : command.observe === true ? "local" : undefined;
  if (back) { note(`command.observe ${JSON.stringify(command.observe)} → "${back}"`); command.observe = back; }
  if (!isObject(command.action)) return;
  // A wait written on the command means the same as one on its action.
  if (isObject(command.waitFor) && command.action.waitFor === undefined) {
    command.action.waitFor = command.waitFor; delete command.waitFor;
    note("command.waitFor → action.waitFor");
  }
  const own = translated(command.action, "action", note, picture);
  command.action = own.length === 1 ? own[0]! : { kind: "sequence", steps: own };
  normalizeAction(command.action as Value, "action", note);
  if (isObject(command.action) && command.action.kind === "sequence" && Array.isArray(command.action.steps)) {
    command.action.steps = command.action.steps.flatMap((step, index) => isObject(step) ? translated(step, `action.steps[${index}]`, note, picture) : [step]);
    lastRead(command, command.action, note);
    (command.action.steps as unknown[]).forEach((step, index) => { if (isObject(step)) normalizeAction(step, `action.steps[${index}]`, note); });
    const steps: unknown[] = [];
    for (const [index, step] of (command.action.steps as unknown[]).entries()) steps.push(...splitWait(step, `action.steps[${index}]`, note));
    if (steps.length <= MAX_STEPS) command.action.steps = steps;
  } else {
    const steps = splitWait(command.action, "action", note);
    if (steps.length > 1) command.action = { kind: "sequence", steps };
  }
  // A receipt has room for every step it reports; asking for less only asked for a short answer.
  const action = command.action as Value;
  const all = action.kind === "sequence" && Array.isArray(action.steps) ? action.steps as unknown[] : [action], steps = all.length;
  pauseRoom(command, all, note);
  const least = receiptBytes(steps);
  if (steps <= MAX_STEPS && typeof command.maxBytes === "number" && command.maxBytes >= MIN_OUTPUT_BYTES && command.maxBytes < least) {
    note(`command.maxBytes ${command.maxBytes} → ${least}`); command.maxBytes = least;
  }
}

/** `{ commandId, action: "click", ref }` or `{ commandId, kind: "click", ref }`: the action's fields written on what holds it. */
function ownFields(holder: Value, keep: readonly string[], path: string, note: (text: string) => void): void {
  const { action } = holder, kind = typeof action === "string" ? action : action === undefined && typeof holder.kind === "string" ? holder.kind : undefined;
  if (kind === undefined || !/^[\w. -]{1,60}$/u.test(kind)) return;
  const own: Value = { kind };
  for (const key of Object.keys(holder)) if (key !== "kind" && !keep.includes(key)) { own[key] = holder[key]; delete holder[key]; }
  delete holder.kind; holder.action = own;
  note(`${path} "${kind}" and the fields beside it → { kind, … }`);
}

/** Other tools end a batch with a screenshot or a page read: that is what the command returns. */
function lastRead(command: Value, action: Value, note: (text: string) => void): void {
  const steps = action.steps as unknown[], last = steps.at(-1);
  if (steps.length < 2 || !isObject(last) || typeof last.kind !== "string" || Object.keys(last).length !== 1) return;
  const read = READS[plainName(last.kind)], back = read === "browser.screenshot" ? "screenshot" : read === "browser.observe" ? "local" : undefined;
  if (!back || command.observe !== undefined && command.observe !== back) return;
  action.steps = steps.slice(0, -1); command.observe = back;
  note(`the last step "${last.kind}" → command.observe "${back}"`);
}

/** Pauses that use all of the command's time would end it as timed out, whatever the page did. */
function pauseRoom(command: Value, steps: readonly unknown[], note: (text: string) => void): void {
  const pauses = steps.filter(isObject).map(step => step.kind === "wait_for" ? step : isObject(step.waitFor) ? step.waitFor : {}).filter(wait => typeof wait.ms === "number");
  const only = steps.length === 1 && pauses.length === 1 ? pauses[0]! : undefined;
  if (only && (only.ms as number) > LONGEST_PAUSE_MS && (only.ms as number) <= MAX_TIMEOUT_MS) { note(`a pause of ${String(only.ms)} ms → ${LONGEST_PAUSE_MS}, the longest that leaves time to answer`); only.ms = LONGEST_PAUSE_MS; }
  const total = pauses.reduce((sum, wait) => sum + (wait.ms as number), 0);
  if (typeof command.timeoutMs !== "number" || total < command.timeoutMs || total >= MAX_TIMEOUT_MS) return;
  const room = Math.min(total + COMMAND_ROOM_MS, MAX_TIMEOUT_MS);
  note(`command.timeoutMs ${command.timeoutMs} → ${room}: its pauses alone take ${total}`); command.timeoutMs = room;
}

/** `waitFor` on an action that has none of its own (navigate, fill, …) means: do it, then wait. */
function splitWait(step: unknown, path: string, note: (text: string) => void): unknown[] {
  // Other tools submit a form from the fill itself.
  if (isObject(step) && (step.kind === "fill" || step.kind === "type") && typeof step.submit === "boolean") {
    const { submit, waitFor: after, ...action } = step;
    note(submit ? `${path}.submit → a following press of Enter` : `${path}.submit false dropped`);
    const steps = submit ? [action, { kind: "press", target: action.target, keys: ["Enter"] }] : [action];
    return isObject(after) && after.kind === undefined ? [...steps, { kind: "wait_for", ...after }] : steps;
  }
  if (!isObject(step) || !isObject(step.waitFor) || typeof step.kind !== "string" || WAITING_KINDS.has(step.kind) || step.kind === "wait_for" || step.kind === "sequence") return [step];
  const { waitFor, ...action } = step;
  if (waitFor.kind !== undefined) return [step];
  note(`${path}.waitFor → a following wait_for step`);
  return [action, { kind: "wait_for", ...waitFor }];
}

/** The contract's kind for an action name written another way. */
export function knownKind(given: string): string | undefined {
  const name = plainName(given);
  return Object.hasOwn(CLICK_ALIASES, name) ? "click" : Object.hasOwn(KIND_ALIASES, name) ? KIND_ALIASES[name] : SETTLE_KINDS.has(name) ? "wait_for" : ACTION_KINDS.has(name) ? name : undefined;
}

function normalizeAction(action: Value, path: string, note: (text: string) => void): void {
  if (action.kind === undefined && typeof action.type === "string" && (ACTION_KINDS.has(action.type) || knownKind(action.type))) {
    action.kind = action.type; delete action.type;
    note(`${path}.type → ${path}.kind`);
  }
  if (typeof action.kind === "string" && !ACTION_KINDS.has(action.kind)) {
    const given = action.kind, click = CLICK_ALIASES[plainName(given)], kind = knownKind(given);
    if (kind) { action.kind = kind; for (const key of Object.keys(click ?? {})) action[key] ??= click![key];
      if (SETTLE_KINDS.has(plainName(given)) && !WAIT_FIELDS.some(key => key !== "timeoutMs" && action[key] !== undefined)) action.state = "settled";
      note(`${path}.kind "${given}" → "${kind}"`); }
  }
  if (action.kind === "sequence") {
    for (const key of ["actions", "commands"]) if (action.steps === undefined && Array.isArray(action[key])) { action.steps = action[key]; delete action[key]; note(`${path}.${key} → ${path}.steps`); }
    return;
  }
  pointClick(action, path, note);
  if (typeof action.kind === "string" && TARGET_KINDS.has(action.kind) && action.target === undefined && action.at === undefined && action.path === undefined) flatTarget(action, path, note);
  if (action.kind === "navigate" && action.url === undefined && typeof action.value === "string") { action.url = action.value; delete action.value; note(`${path}.value → ${path}.url`); }
  if (action.kind === "navigate") address(action, `${path}.url`, note);
  if (action.kind === "scroll") normalizeScroll(action, path, note);
  if (action.kind === "set_files") {
    for (const key of ["path", "file", "paths", "filePath"]) if (action.files === undefined && action[key] !== undefined) { action.files = action[key]; delete action[key]; note(`${path}.${key} → ${path}.files`); }
    if (typeof action.files === "string") { action.files = [action.files]; note(`${path}.files → a list`); }
  }
  if (typeof action.kind === "string" && DRAG_KINDS.has(action.kind)) { note(`${path}.kind "${action.kind}" → "drag"`); action.kind = "drag"; }
  if (action.kind === "drag") {
    // The dragged element is `target` and the drop target `to`; the other common spellings mean the same.
    const named = ["source", "from"].filter(key => action[key] !== undefined);
    if (named.length === 1) {
      const key = named[0]!;
      if (action.to === undefined && action.target !== undefined) { action.to = action.target; delete action.target; note(`${path}.target → ${path}.to`); }
      if (action.target === undefined) { action.target = action[key]; delete action[key]; note(`${path}.${key} → ${path}.target`); }
    }
    for (const key of ["destination", "dropTarget", "toTarget"]) {
      if (action.to === undefined && action[key] !== undefined) { action.to = action[key]; delete action[key]; note(`${path}.${key} → ${path}.to`); }
    }
    if (action.to !== undefined) action.to = normalizeTarget(action.to, `${path}.to`, note);
  }
  // A field is named by its label.
  if ((action.kind === "fill" || action.kind === "type" || action.kind === "clear") && isObject(action.target) && Object.keys(action.target).length === 1 && typeof action.target.label === "string") {
    action.target = { kind: "semantic", role: "textbox", name: action.target.label }; note(`${path}.target.label → a textbox with that name`);
  }
  if (action.target !== undefined) action.target = normalizeTarget(action.target, `${path}.target`, note);
  // press takes a chord as `keys`; `key`, or a string such as "Control+a", can only mean that chord.
  if (action.kind === "press") {
    // A single key named as text by an action called "key" is that key, not typed text.
    if (action.keys === undefined && action.key === undefined && typeof action.text === "string" && /^(?:Enter|Return|Tab|Escape|Esc|Backspace|Delete|Arrow(?:Up|Down|Left|Right)|Page(?:Up|Down)|Home|End)$/u.test(action.text)) { action.keys = [action.text]; delete action.text; note(`${path}.text → ${path}.keys`); }
    if (action.keys === undefined && action.key !== undefined) { action.keys = action.key; delete action.key; note(`${path}.key → ${path}.keys`); }
    const given = typeof action.keys === "string" ? [action.keys] : action.keys;
    if (Array.isArray(given) && given.every(key => typeof key === "string" && key.length > 0)) {
      const parts = chord(given as string[]);
      if (typeof action.keys === "string" || JSON.stringify(parts) !== JSON.stringify(given)) { action.keys = parts; note(`${path}.keys "${parts.join("+")}" → [${parts.map(part => JSON.stringify(part)).join(", ")}]`); }
    }
  }
  // fill and type take `value`; `text` there can only mean the same thing (press keeps its own `text`).
  if ((action.kind === "fill" || action.kind === "type") && action.value === undefined && typeof action.text === "string") {
    action.value = action.text; delete action.text;
    note(`${path}.text → ${path}.value`);
  }
  // Typing with no field named goes to whatever has the focus, as keys do.
  if (action.kind === "type" && action.target === undefined && typeof action.value === "string") {
    action.kind = "press"; action.text = action.value; delete action.value; note(`${path} type without a target → press text into the focused field`);
  }
  if (action.kind === "select") {
    for (const key of ["values", "options"]) if (action.value === undefined && Array.isArray(action[key]) && (action[key] as unknown[]).length === 1) { action.value = (action[key] as unknown[])[0]; delete action[key]; note(`${path}.${key} → ${path}.value`); }
    if (action.value === undefined && typeof action.option === "string") { action.value = action.option; delete action.option; note(`${path}.option → ${path}.value`); }
    if (action.value === undefined && typeof action.label === "string") { action.value = action.label; delete action.label; note(`${path}.label → ${path}.value`); }
    if (isObject(action.value)) {
      const keys = Object.keys(action.value);
      const only = keys.length === 1 && ["label", "value", "text"].includes(keys[0]!) ? action.value[keys[0]!] : undefined;
      if (typeof only === "string") { action.value = only; note(`${path}.value.${keys[0]} → ${path}.value`); }
    }
  }
  if (action.kind === "wait_for") {
    if (action.timeoutMs === undefined && typeof action.timeout === "number") { action.timeoutMs = action.timeout; delete action.timeout; note(`${path}.timeout → ${path}.timeoutMs`); }
    // The condition is written on the wait itself. A nested waitFor, or a flat ref/selector/role, is lifted
    // and cleaned like any waitFor; a field given in both places is left for the strict check to refuse.
    if (isObject(action.condition) && action.waitFor === undefined) { action.waitFor = action.condition; delete action.condition; note(`${path}.condition → ${path}`); }
    if (Object.keys(action).length === 1) { action.state = "settled"; note(`${path} with nothing to wait for → state "settled"`); }
    waitWords(action, path, note);
    settle(action, path, note);
    pause(action, path, note);
    const nested = isObject(action.waitFor) ? action.waitFor : {};
    const condition: Value = { ...nested };
    let conflict = false;
    for (const key of [...WAIT_FIELDS, "ref", "selector", "role", "name"]) {
      if (action[key] === undefined) continue;
      if (condition[key] !== undefined && JSON.stringify(condition[key]) !== JSON.stringify(action[key])) conflict = true;
      condition[key] = action[key];
    }
    if (!conflict) {
      const before = JSON.stringify(condition);
      normalizeWaitFor(condition, action.waitFor !== undefined ? `${path}.waitFor` : path, note);
      // An unrecognized nested kind would replace the action's own kind: leave it for the strict check.
      if (condition.kind !== undefined) return;
      if (action.waitFor !== undefined) note(`${path}.waitFor.{${Object.keys(nested).join(",")}} → ${path}`);
      else if (JSON.stringify(condition) === before) return;
      for (const key of ["waitFor", ...WAIT_FIELDS, "ref", "selector", "role", "name"]) delete action[key];
      Object.assign(action, condition);
    }
    return;
  }
  if (isObject(action.waitFor)) normalizeWaitFor(action.waitFor, `${path}.waitFor`, note);
}

/** A wait for the page to load, go idle or stop changing, and for nothing on it. */
function settle(wait: Value, path: string, note: (text: string) => void): void {
  const given = typeof wait.state === "string" ? wait.state.toLowerCase() : undefined;
  if (given === "settled" && wait.keepWaiting !== undefined) { delete wait.keepWaiting; note(`${path}.keepWaiting dropped: a wait for "settled" ends when the page settles`); }
  if (given === undefined || !SETTLE_STATES.has(given)) return;
  if (["url", "title", "text", "target", "value", "ref", "selector", "role", "name", "waitFor"].some(key => wait[key] !== undefined)) return;
  note(`${path}.state "${wait.state as string}" → "settled"`); wait.state = "settled"; delete wait.keepWaiting;
}

/** Text that should go, and a selector that is a text, by other tools' names. */
function waitWords(wait: Value, path: string, note: (text: string) => void): void {
  if (typeof wait.textGone === "string" && wait.text === undefined && wait.state === undefined) { wait.text = wait.textGone; wait.state = "hidden"; delete wait.textGone; note(`${path}.textGone → ${path}.text with state "hidden"`); }
  const text = typeof wait.selector === "string" && wait.text === undefined && wait.target === undefined ? /^text=(["']?)([^"']+)\1$/u.exec(wait.selector) : null;
  if (text) { wait.text = text[2]; delete wait.selector; note(`${path}.selector "text=" → ${path}.text`); }
}

/** A wait given only as a length of time. Other tools give `duration` and `time` in seconds; a number too large for that is
 * milliseconds, and one that could be either is left to be refused. */
function pause(wait: Value, path: string, note: (text: string) => void): void {
  const condition = ["text", "url", "title", "target", "state", "ref", "selector", "role"].some(key => wait[key] !== undefined), to = condition ? "timeoutMs" : "ms";
  for (const key of ["milliseconds", "duration", "time", "seconds"] as const) {
    const given = wait[key];
    if (wait[to] !== undefined || typeof given !== "number" || !(given > 0)) continue;
    const unit = key === "milliseconds" ? 1 : key === "seconds" || given <= 60 ? 1000 : given >= 250 ? 1 : undefined;
    if (unit === undefined) continue;
    wait[to] = Math.round(given * unit); delete wait[key]; note(`${path}.${key} ${given} → ${path}.${to} ${wait[to] as number}`);
  }
  // A length beside a condition is how long to wait for it at the most.
  if (condition && typeof wait.ms === "number") {
    if (wait.timeoutMs === undefined) { wait.timeoutMs = wait.ms; note(`${path}.ms beside a condition → ${path}.timeoutMs`); }
    else note(`${path}.ms dropped: timeoutMs is the limit`);
    delete wait.ms;
  }
  // A pause needs no limit of its own.
  if (typeof wait.ms === "number" && !condition) {
    if (typeof wait.timeoutMs === "number" && wait.timeoutMs >= wait.ms) { delete wait.timeoutMs; note(`${path}.timeoutMs dropped: ms alone is the whole wait`); }
  }
  const only = Object.keys(wait).filter(key => key !== "kind");
  if (only.length === 1 && ["timeoutMs", "timeout"].includes(only[0]!)) { wait.ms = wait[only[0]!]; delete wait[only[0]!]; note(`${path}.${only[0]} with no condition → ${path}.ms`); }
}

/** A click on a point, written as a click with `at`, with the point as its target, or with x and y on it. */
function pointClick(action: Value, path: string, note: (text: string) => void): void {
  if (action.kind !== "click" && action.kind !== "hover") return;
  const target = isObject(action.target) && action.target.ref === undefined && action.target.selector === undefined && action.target.role === undefined ? action.target : undefined;
  const point = isObject(action.at) && action.target === undefined ? action.at : target && typeof target.x === "number" ? target
    : action.target === undefined && action.ref === undefined && action.selector === undefined && action.role === undefined && action.element === undefined ? action : undefined;
  if (!point || typeof point.x !== "number" || typeof point.y !== "number") return;
  const { captureId, x, y } = point, given = action.kind;
  delete action.at; delete action.target; if (action.button === "left" || given === "hover") delete action.button;
  Object.assign(action, { kind: given === "click" ? "click_at" : "move", ...(captureId === undefined ? {} : { captureId }), x, y });
  note(`${path} ${given} on a point → ${action.kind}`);
}

function normalizeWaitFor(waitFor: Value, path: string, note: (text: string) => void): void {
  camelFields(waitFor, `${path}.`, note); waitWords(waitFor, path, note); settle(waitFor, path, note); pause(waitFor, path, note);
  if (waitFor.timeoutMs === undefined && typeof waitFor.timeout === "number") { waitFor.timeoutMs = waitFor.timeout; delete waitFor.timeout; note(`${path}.timeout → ${path}.timeoutMs`); }
  // `kind` used for the state (`{ kind: "visible", target }`), or for a target written flat (`{ kind: "ref", ref }`).
  if (typeof waitFor.kind === "string") {
    if (WAIT_STATES.has(waitFor.kind) && waitFor.state === undefined) { waitFor.state = waitFor.kind; delete waitFor.kind; note(`${path}.kind → ${path}.state`); }
    // `{ kind: "text", text }`: the kind names the field that says it.
    else if (["text", "url", "title", "value", "ms"].includes(waitFor.kind) && waitFor[waitFor.kind] !== undefined) { note(`${path}.kind dropped: ${waitFor.kind} says it`); delete waitFor.kind; }
    else if (["ref", "selector", "semantic"].includes(waitFor.kind) && waitFor.target === undefined) {
      const target: Value = { kind: waitFor.kind };
      for (const key of ["ref", "selector", "role", "name", "exact"]) if (waitFor[key] !== undefined) { target[key] = waitFor[key]; delete waitFor[key]; }
      delete waitFor.kind; waitFor.target = target;
      note(`${path}.{kind,…} → ${path}.target`);
    }
  }
  // The element written flat, as releases before 0.7.8 took it.
  if (waitFor.target === undefined) {
    const flat = waitFor.ref !== undefined ? { kind: "ref", ref: waitFor.ref }
      : waitFor.selector !== undefined ? { kind: "selector", selector: waitFor.selector }
      : waitFor.role !== undefined && waitFor.name !== undefined ? { kind: "semantic", role: waitFor.role, name: waitFor.name } : undefined;
    const used = waitFor.ref !== undefined ? ["ref"] : waitFor.selector !== undefined ? ["selector"] : ["role", "name"];
    const others = ["ref", "selector", "role"].filter(key => !used.includes(key) && waitFor[key] !== undefined);
    if (flat && !others.length) {
      for (const key of used) delete waitFor[key];
      waitFor.target = flat;
      note(`${path}.${used.join("+")} → ${path}.target`);
    }
  }
  // A role alone: any element with it.
  if (waitFor.target === undefined && typeof waitFor.role === "string" && waitFor.name === undefined && waitFor.text === undefined) {
    waitFor.target = { role: waitFor.role }; delete waitFor.role;
  }
  if (waitFor.target !== undefined) waitFor.target = normalizeTarget(waitFor.target, `${path}.target`, note);
  // Text counts once it shows, which is what these states ask.
  if (waitFor.target === undefined && waitFor.text !== undefined && (waitFor.state === "visible" || waitFor.state === "attached")) { note(`${path}.state "${waitFor.state}" dropped: a text wait is for text that shows`); delete waitFor.state; }
  numeric(waitFor, "timeoutMs", `${path}.timeoutMs`, note);
}

/** The element written on the action itself: `{ kind: "click", ref }`, `{ selector }`, `{ role, name }` or `{ element }`. */
function flatTarget(action: Value, path: string, note: (text: string) => void): void {
  const named = [isObject(action.element) || typeof action.element === "string" && REF.test(action.element) ? "element" : "", action.ref !== undefined ? "ref" : "", action.selector !== undefined ? "selector" : "", action.role !== undefined && action.name !== undefined ? "role" : ""].filter(Boolean);
  if (named.length !== 1) return;
  const way = named[0]!, used = way === "role" ? ["role", "name", "exact"] : way === "ref" ? ["ref", "snapshotId"] : [way];
  const target = way === "element" ? action.element : { kind: way === "role" ? "semantic" : way, ...Object.fromEntries(used.filter(key => action[key] !== undefined).map(key => [key, action[key]])) };
  for (const key of used) delete action[key];
  action.target = target;
  note(`${path}.${way === "role" ? "role+name" : way} → ${path}.target`);
}

/** A wheel by direction or by one axis; `amount` below 30 counts wheel ticks, as other tools do. */
function normalizeScroll(action: Value, path: string, note: (text: string) => void): void {
  for (const [from, to] of [["deltaX", "x"], ["deltaY", "y"], ["dx", "x"], ["dy", "y"]] as const) if (action[to] === undefined && typeof action[from] === "number") { action[to] = action[from]; delete action[from]; note(`${path}.${from} → ${path}.${to}`); }
  if (action.x === undefined && action.y === undefined && typeof action.direction === "string" && ["up", "down", "left", "right"].includes(action.direction)) {
    const key = ["amount", "pixels", "distance"].find(name => typeof action[name] === "number"), given = key ? action[key] as number : undefined;
    if (given !== undefined && given <= 0) return;
    const size = given === undefined ? SCROLL_STEP : given < 30 ? given * 100 : given, sign = action.direction === "up" || action.direction === "left" ? -1 : 1;
    const across = action.direction === "left" || action.direction === "right";
    note(`${path}.direction "${action.direction}" → ${across ? "x" : "y"} ${sign * size}`);
    action.x = across ? sign * size : 0; action.y = across ? 0 : sign * size;
    delete action.direction; if (key) delete action[key];
  }
  if (typeof action.x === "number" && action.y === undefined) action.y = 0;
  if (typeof action.y === "number" && action.x === undefined) action.x = 0;
}

/** `"e12"` is a ref; an object with exactly one way to find the element gets its `kind`. */
export function normalizeTarget(target: unknown, path: string, note: (text: string) => void): unknown {
  if (typeof target === "string" && REF.test(target)) { note(`${path} "${target}" → { kind: "ref" }`); return { kind: "ref", ref: target }; }
  if (typeof target === "string") {
    const bracketed = /^(?:\[(?:ref=)?|ref=|@)(e\d{1,9})\]?$/u.exec(target);
    if (bracketed) { note(`${path} "${target}" → { kind: "ref" }`); return { kind: "ref", ref: bracketed[1] }; }
    const written = playwrightTarget(target);
    if (written) { note(`${path} "${target.slice(0, 40)}" → ${JSON.stringify(written).slice(0, 160)}`); return written; }
    if (CSS_TEXT.test(target)) { note(`${path} "${target.slice(0, 40)}" → { kind: "selector" }`); return { kind: "selector", selector: target }; }
    return target;
  }
  if (!isObject(target)) return target;
  if (target.kind === "ref" && typeof target.ref === "string" && /^\[e\d{1,9}\]$/u.test(target.ref)) { note(`${path}.ref "${target.ref}" → "${target.ref.slice(1, -1)}"`); return { ...target, ref: target.ref.slice(1, -1) }; }
  if (target.kind === "role" || target.kind === "css") { const kind = target.kind === "css" ? "selector" : "semantic"; note(`${path}.kind "${target.kind}" → "${kind}"`); target.kind = kind; }
  if (target.css !== undefined && target.selector === undefined && (target.kind === undefined || target.kind === "selector")) { target.selector = target.css; delete target.css; note(`${path}.css → ${path}.selector`); }
  const written = (target.kind === undefined || target.kind === "selector") && typeof target.selector === "string" && target.ref === undefined && target.role === undefined ? playwrightTarget(target.selector) : undefined;
  if (written) { note(`${path}.selector "${String(target.selector).slice(0, 40)}" → ${JSON.stringify(written).slice(0, 160)}`); return written; }
  // Named by the text it shows, with or without its role.
  if ((target.kind === undefined || target.kind === "text" || target.kind === "semantic") && typeof target.text === "string" && target.name === undefined && target.ref === undefined && target.selector === undefined) {
    const role = typeof target.role === "string" ? target.role : "control";
    note(`${path}.text → a ${role} with that text`);
    return { kind: "semantic", role, name: target.text, exact: target.exact === true };
  }
  if ((target.kind === undefined || target.kind === "semantic") && typeof target.role === "string" && target.name === undefined && target.ref === undefined && target.selector === undefined) {
    note(`${path} role alone → any ${target.role}`);
    return { kind: "semantic", role: target.role, name: "", exact: false };
  }
  if (target.kind === "semantic" && target.role === undefined && typeof target.name === "string") { note(`${path} name alone → any control with that name`); return { ...target, role: "control" }; }
  if (target.kind !== undefined) return target;
  const ways = [target.ref !== undefined ? "ref" : "", target.selector !== undefined ? "selector" : "", target.role !== undefined && target.name !== undefined ? "semantic" : ""].filter(Boolean);
  if (ways.length !== 1) return target;
  note(`${path}.kind = "${ways[0]}"`);
  return { kind: ways[0], ...target };
}

/** An address without its scheme, as a person types it. */
function address(holder: Value, path: string, note: (text: string) => void): void {
  const full = typeof holder.url === "string" ? fullAddress(holder.url) : undefined;
  if (full) { note(`${path} without a scheme → ${full.slice(0, 7 + Number(full.startsWith("https")))}…`); holder.url = full; }
}

function atMost(value: Value, key: string, most: number, path: string, note: (text: string) => void): void {
  if (typeof value[key] === "number" && (value[key] as number) > most) { note(`${path} ${value[key]} → ${most}, the most`); value[key] = most; }
}

function numeric(value: Value, key: string, path: string, note: (text: string) => void): void {
  if (typeof value[key] === "string" && /^\d{1,15}$/u.test(value[key] as string)) { value[key] = Number(value[key]); note(`${path} "${value[key]}" → number`); }
  if (key === "timeoutMs" && typeof value[key] === "number" && (value[key] as number) > MAX_TIMEOUT_MS) { note(`${path} ${value[key]} → ${MAX_TIMEOUT_MS}, the longest`); value[key] = MAX_TIMEOUT_MS; }
  // An output budget below the smallest one only asks for less room than every result needs.
  if (key === "maxBytes" && typeof value[key] === "number" && Number.isInteger(value[key]) && (value[key] as number) > 0 && (value[key] as number) < MIN_OUTPUT_BYTES) {
    note(`${path} ${value[key]} → ${MIN_OUTPUT_BYTES}`); value[key] = MIN_OUTPUT_BYTES;
  }
}
