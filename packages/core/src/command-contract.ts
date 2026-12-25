export const ENGINE_ERRORS = [
  "invalid_arguments", "command_id_conflict", "command_expired", "command_sequence_gap",
  "queue_full", "session_closed", "session_quarantined", "cancelled", "timed_out", "page_reopened",
  "not_found", "ambiguous", "search_incomplete", "stale_target", "target_moved", "target_covered", "target_not_editable",
  "sensitive_target", "evidence_unavailable", "input_failed", "read_failed",
  "navigation_failed", "connection_lost", "cleanup_uncertain", "unsupported_capability",
  "output_budget", "work_limit", "unknown_command", "unknown_page", "cursor_expired",
  "dialog_opened", "unsupported_structure", "invalid_file_path", "file_not_found", "symlink_not_allowed",
  "file_too_large", "file_total_too_large", "file_type_not_allowed", "file_changed", "operator_control",
  "browser_launch_failed", "frame_off_site", "not_password_field", "not_code_field", "stale_ref", "unknown_watch", "previous_failed", "other_account",
] as const;
export type EngineErrorCode = typeof ENGINE_ERRORS[number];
export class EngineError extends Error {
  readonly code: EngineErrorCode;
  /** Where a multi-step operation failed, for example a browser launch phase. */
  readonly phase: string | undefined;
  /** Bounded page-derived context, for example what covers a target. Untrusted page content. */
  readonly detail: string | undefined;
  constructor(code: EngineErrorCode, phase?: string, detail?: string) { super(code); this.name = "EngineError"; this.code = code; this.phase = phase; this.detail = detail; }
}
/** Why a borrowed tab's page ended while the tab may still be open. Chrome gives a closed tab and one another extension put
 * a frame in the same reason, and lets no extension hold a tab showing such a frame. */
export const detachedDetail = (reason: string): string => `Chrome detached the debugger from this tab (${reason}).${reason === "target_closed" ? " If the tab is still open, another browser extension put a frame in the page, as a password manager does on a text field: start a new session on the address, and ask the person to turn that in-page menu off if it happens again." : ""}`;
/** How a transport says its browser or link is gone. */
const LINK_ENDED = new Set<unknown>(["connection_lost", "cdp_transport_closed", "cdp_incomplete_frame", "cdp_write_failed"]);
export function engineErrorCode(error: unknown): EngineErrorCode {
  if (error instanceof EngineError) return error.code;
  return error instanceof Error && (LINK_ENDED.has((error as { code?: unknown }).code) || LINK_ENDED.has(error.message)) ? "connection_lost" : "evidence_unavailable";
}
/** What a code means and what to do next, for a failure whose site knew nothing more specific. */
const ENGINE_ERROR_DETAILS: Readonly<Record<EngineErrorCode, string>> = Object.freeze({
  invalid_arguments: "The command does not match the tool's schema.",
  command_id_conflict: "This commandId was used for a different command; send the session's nextCommandId.",
  command_expired: "This command's receipt is no longer kept.",
  command_sequence_gap: "This commandId skips ahead; send the session's nextCommandId.",
  queue_full: "Too many commands are queued for this session; wait for one to finish.",
  session_closed: "The session has stopped; start a new one.",
  session_quarantined: "The session could not confirm its cleanup and takes no more commands; start a new one.",
  cancelled: "The command was cancelled.",
  timed_out: "The command did not finish within its timeoutMs.",
  page_reopened: "The page was opened again and is not as it was; observe it before acting.",
  not_found: "Nothing on the page matches the target; observe for current refs.",
  ambiguous: "The target matches more than one element; use a ref from observe or a narrower selector.",
  search_incomplete: "The page could not be searched completely: frames were still loading or did not answer. Retry once it settles.",
  stale_target: "The element is gone: its document changed or it was removed. Observe again.",
  stale_ref: "The ref no longer names an element; observe again for current refs.",
  target_moved: "The element moved before the pointer reached it; retry.",
  target_covered: "Another element covers the target; dismiss or close it first.",
  target_not_editable: "The element is disabled, hidden, out of reach or does not take this input, or a page dialog is open.",
  sensitive_target: "Password and payment fields are not filled or read through model commands.",
  evidence_unavailable: "The browser did not return the facts needed to do this safely. Look again with observe or screenshot before acting.",
  input_failed: "The browser refused the input.",
  read_failed: "The page could not be read; try again, or take a screenshot.",
  navigation_failed: "The browser could not load the address.",
  connection_lost: "The connection to the browser broke. The session connects again at its next call when it can: observe before acting.",
  cleanup_uncertain: "The session could not confirm its cleanup and has stopped.",
  unsupported_capability: "This action is not supported on this page or connection.",
  output_budget: "The result does not fit maxBytes; raise maxBytes or narrow the read.",
  work_limit: "This is more than one call may do; narrow it with scope or a selector, or send fewer steps.",
  unknown_command: "This session has no command with that commandId.",
  unknown_page: "This session has no page with that pageId; browser.pages.list shows the ones it has.",
  cursor_expired: "The document cursor expired; read the document again.",
  dialog_opened: "A page dialog (alert, confirm or prompt) opened; accept or dismiss it.",
  unsupported_structure: "The element's structure is not supported for this; read it with a plain observe (no mode) or browser.document.read.",
  invalid_file_path: "File paths must be absolute local paths.",
  file_not_found: "A file does not exist.",
  symlink_not_allowed: "A file path is a symbolic link.",
  file_too_large: "A file is larger than the per-file limit.",
  file_total_too_large: "The files together are larger than the total limit.",
  file_type_not_allowed: "A file's content is not an allowed type.",
  file_changed: "A file changed while it was being read.",
  operator_control: "A person is controlling the page; wait until control is handed back.",
  browser_launch_failed: "The browser could not start.",
  frame_off_site: "The field's frame is not on the sign-in site.",
  not_password_field: "A secret value goes only into a password field.",
  not_code_field: "A sign-in code goes only into a code field, or one box per character of it.",
  previous_failed: "The command before this one did not succeed, so this one did not run. Read that receipt, then send what is still needed.",
  other_account: "The page is in another store or account than this session belongs to; nothing was sent.",
  unknown_watch: "This session has no watch with that watchId; start a new watch.",
});
export function engineErrorDetail(code: EngineErrorCode): string { return ENGINE_ERROR_DETAILS[code]; }
export type EngineDispatch = "not_started" | "attempted" | "acknowledged";
export type EngineFinish = "completed" | "rejected" | "failed" | "cancelled" | "timed_out";
export type EnginePostcondition =
  | Readonly<{ state: "not_requested" }>
  /** `condition` is a wait; when met, `condition` names what held (a state such as hidden or enabled, or url, title or text). */
  | Readonly<{ state: "met" | "not_met" | "unknown"; kind: "value" | "navigation" | "visible" | "files" | "viewport" | "condition"; condition?: string }>;
export type EngineTarget =
  /** `snapshotId`: the observation the ref came from, so a ref that is gone is reported as `stale_ref` with why. */
  | Readonly<{ kind: "ref"; ref: string; snapshotId?: string }>
  | Readonly<{ kind: "selector"; selector: string }>
  /** Role "control" is any control (CONTROL_ROLES); an empty name with exact false is any element with the role. */
  | Readonly<{ kind: "semantic"; role: string; name: string; exact: boolean }>;
/** An element is named with the same `target` as every action; `state` says what to wait for on it. */
export type EngineWaitFor = Readonly<{
  url?: string; title?: string; text?: string; target?: EngineTarget; value?: string;
  /** settled, with nothing else: the page loaded and stopped changing. */
  state?: "attached" | "detached" | "visible" | "hidden" | "enabled" | "disabled" | "checked" | "unchecked" | "value" | "settled";
  timeoutMs?: number;
  /** Wait the whole timeoutMs, or ms, also on a page that stands still: for what comes from outside it, such as a job on a server. */
  keepWaiting?: true;
  /** Only this long, with no condition; more than 5 s of it ends once the page has stood still for 5 s. */
  ms?: number;
}>;
export const ENGINE_WAIT_STATES = ["attached", "detached", "visible", "hidden", "enabled", "disabled", "checked", "unchecked", "value", "settled"] as const;
export type EngineFill = Readonly<{ kind: "fill"; target: EngineTarget; value: string }>;
export type EngineType = Readonly<{ kind: "type"; target: EngineTarget; value: string }>;
export type EngineClear = Readonly<{ kind: "clear"; target: EngineTarget }>;
export type EngineEdit = Readonly<{kind:'edit';target:EngineTarget;match:string;replacement:string;prefix?:string;suffix?:string;occurrence?:number}>;
/** Keys held during a click. */
export const ENGINE_MODIFIERS = ["Alt", "Control", "Meta", "Shift"] as const;
export type EnginePointer = Readonly<{ button?: "left" | "right" | "middle"; clickCount?: number; modifiers?: readonly (typeof ENGINE_MODIFIERS)[number][] }>;
export type EngineClick = EnginePointer & Readonly<{ kind: "click"; target: EngineTarget; waitFor?: EngineWaitFor }>;
/** Puts a checkbox, radio or switch in the named state; one already in it is left alone. */
export type EngineCheck = Readonly<{ kind: "check" | "uncheck"; target: EngineTarget }>;
export type EngineHover = Readonly<{ kind: "hover"; target: EngineTarget; waitFor?: EngineWaitFor }>;
/** Press on `target`, move to `to` and release there: native HTML5 drag and drop or a mouse-driven drag. */
export type EngineDrag = Readonly<{ kind: "drag"; target: EngineTarget; to: EngineTarget; waitFor?: EngineWaitFor }>;
/** Press at the first point of a screenshot, move through the others and release at the last: a slider, a crop, a drawing. */
export type EngineDragPath = Readonly<{ kind: "drag"; captureId: string; path: readonly Readonly<{ x: number; y: number }>[]; waitFor?: EngineWaitFor }>;
/** A place on a screenshot, in pixels of its own image. */
export type EngineCapturePoint = Readonly<{ captureId: string; x: number; y: number }>;
/** `expectedRef` (click_at): the control the point must be on when it is pressed, as observe names it for the point. */
export type EngineClickAt = EnginePointer & EngineCapturePoint & Readonly<{ kind: "click_at" | "move"; expectedRef?: string; waitFor?: EngineWaitFor }>;
/** Closes the page the command is on, one the session's first page opened. */
export type EngineClosePage = Readonly<{ kind: "close_page" }>;
export type EngineSelect = Readonly<{ kind: "select"; target: EngineTarget; value: string }>;
export type EnginePress = Readonly<{ kind: "press"; target?: EngineTarget; keys?: readonly string[]; text?: string }>;
/** Wheel by x/y pixels at the page's top-left, at target (a frame element scrolls the document in it), or at a screenshot point (`at`) in whatever frame is under it. */
export type EngineScroll = Readonly<{ kind: "scroll"; x: number; y: number; target?: EngineTarget; at?: EngineCapturePoint }>;
export type EngineNavigate = Readonly<{ kind: "navigate"; url: string }>;
export type EngineHistory = Readonly<{ kind: "back" | "forward" | "reload" }>;
export type EngineWait = Readonly<{ kind: "wait_for"; waitFor: EngineWaitFor }>;
/** Without dialogId, the page's one open dialog. */
export type EngineDialog = Readonly<{ kind: "dialog_accept" | "dialog_dismiss"; dialogId?: string; promptText?: string }>;
export type EngineResize = Readonly<{kind:'resize';width:number;height:number}>;
export type EngineSetFiles = Readonly<{kind:'set_files';target:EngineTarget;files:readonly string[]}>;
/** Host-only, never parsed from a model command: fill a saved sign-in on a page of `site`. The values travel beside the
 * command in an EngineHostFill, so they never enter the command, its hash, its receipt or its observation. */
/** A `code` field takes a one-time sign-in code (4 to 12 letters or digits): into one code field (a field marked
 * `one-time-code` included, which model fills never reach) or, from its first box, one character per box of a split
 * code input. */
export type EngineSignInFill = Readonly<{ kind: "sign_in_fill"; site: string; fields: readonly Readonly<{ target: EngineTarget; secret: boolean; code?: true }>[] }>;
/** One sign-in field's outcome: filled (value verified), not_met (typed but the field holds something else), refused
 * (with why), or not_started (another field was refused first, so nothing was typed). */
export type EngineSignInFieldResult = Readonly<{ field: number; state: "filled" | "not_met" | "refused" | "not_started"; errorCode?: EngineErrorCode }>;
export type EngineHostFill = { values: string[]; results: EngineSignInFieldResult[] };
export type EngineInputAction = EngineFill | EngineType | EngineClear | EngineEdit | EngineClick | EngineCheck | EngineHover | EngineDrag | EngineDragPath | EngineClickAt | EngineClosePage | EngineSelect | EnginePress | EngineScroll | EngineNavigate | EngineHistory | EngineWait | EngineDialog | EngineResize | EngineSetFiles | EngineSignInFill;
export type EngineAction = EngineInputAction | Readonly<{ kind: "sequence"; steps: readonly EngineInputAction[] }>;
export type EngineCommand = Readonly<{
    commandId: number; pageId?: string; action: EngineAction; timeoutMs: number;
  observe: "local" | "screenshot" | "document" | "none"; maxBytes: number;
  /** With observe screenshot or document: which picture, or which part's text. */
  view?: EngineView;
  /** Runs only if the command before it succeeded, so commands can be sent before their predecessors' receipts are read. */
  afterPrevious?: true;
}>;
/** What `observe: { kind, ... }` asks for, as browser.screenshot and browser.document.read take it. */
export type EngineView = Readonly<{ fullPage?: true; clip?: Readonly<{ x: number; y: number; width: number; height: number }>; scale?: number; scope?: EngineTarget }>;
export type EnginePageStamp = Readonly<{ pageId: string; frameId: string; documentGeneration: number }>;
export type EngineStepReceipt = Readonly<{
  index: number; dispatch: EngineDispatch; postcondition: EnginePostcondition; errorCode?: EngineErrorCode;
  /** With target_covered: the page element over the target (untrusted page content). */
  coveredBy?: string;
  /** Why the step failed and what to do next, when known (may quote untrusted page content). */
  detail?: string;
} & EngineStepFacts>;
/** What a pointer step met, for the agent to check it hit what it meant to. */
export type EngineStepFacts = Readonly<{
  /** click_at and move: the element under the point, as an observation names it (untrusted page content). `ref` when
   * the element already has one; `frame`, the embedded frame's origin, when the point is inside one; `near`, for an
   * element without a name, the words in it or beside it. */
  hit?: Readonly<{ role: string; name: string; near?: string; ref?: string; frame?: string }>;
  /** How long the step waited for its target, when a second or more. */
  waitedMs?: number;
  /** click_at and move: the control at the point had moved, resized or been rebuilt since the screenshot, and the point went with it. */
  followed?: true;
  /** A point on a clipped screenshot: the clip, in page CSS pixels. The point was in pixels of that clip's image. */
  clip?: Readonly<{ x: number; y: number; width: number; height: number }>;
  /** click: the element opens a list the browser draws outside the page, so no picture or read shows it. */
  list?: string;
  /** A wait of a set length that ended before it, and how to wait it all. */
  endedEarly?: string;
  /** A wait that was not met: what the page shows instead. `nearest` are its lines closest to what was waited for
   * (untrusted page content). */
  seen?: Readonly<{ url?: string; title?: string; nearest?: readonly string[]; text?: string }>;
  /** click or click_at without waitFor started loading a document at url: the page's, or an embedded frame's (inFrame,
   * its url without the query). What a read shows next may still be the page before it; wait for what should appear. */
  navigation?: Readonly<{ state: "started"; url?: string; inFrame?: true }>;
  /** set_files: the page was given the files, then replaced their field or emptied it, having taken or refused them. The
   * page says which; look before sending them again. */
  filesGiven?: Readonly<{ field: "replaced" | "emptied" }>;
}>;
export type EngineFieldView = Readonly<{
  ref: string; recordId?: string; role: string; name: string; value?: string; readonly?: boolean; disabled?: boolean;
  checked?: boolean | "mixed"; selected?: boolean; expanded?: boolean; required?: boolean; href?: string; elementType?: string;
  context?: readonly Readonly<{ role: string; name: string }>[];
  invalid?: boolean; validation?: readonly string[]; description?: string;
  fileNames?: readonly string[]; fileCount?: number;
}>;
/** Narrow an observation to controls with this role and/or containing this text (name, description or context). */
export type EngineControlQuery = Readonly<{ role?: string; text?: string }>;
export type EngineControlRecord = EngineFieldView & Readonly<{ recordId: string; kind: "control" | "link" }>;
export type EngineTableRecord = Readonly<{
  kind:"table";recordId:string;ref:string;name:string;coverage:"rendered";
  columns:readonly {id:string;headerIds:readonly string[]}[];
  rows:readonly {id:string;groupId:string;slots:readonly (string|null)[]}[];
  cells:readonly {id:string;row:number;column:number;rowSpan:number;colSpan:number;header:boolean;text:string;
    links:readonly {label:string;href:string}[];headerIds:readonly string[];headersUnresolved:boolean}[];
  complete:boolean;
}>;
export type EngineFormRecord = Readonly<{kind:"form";recordId:string;ref:string;name:string;fields:readonly EngineFieldView[];complete:boolean}>;
export type EngineObservationRecord = EngineControlRecord | EngineTableRecord | EngineFormRecord;
export type EngineRecordShape = 'controls'|'links'|'table'|'form';
/** A non-reset delta replaces records with an empty array. Apply removals and
 * upserts to the named baseline, refresh unchanged refs (including form fields),
 * then apply order. A reset instead supplies the full records array. */
export type EngineObservationDelta = Readonly<{
  baseSnapshotId: string; reset?: boolean;
  resetReason?: 'baseline_unavailable'|'incompatible_scope'|'document_changed'|'incomplete_view'|'full_more_compact';
  added: readonly EngineObservationRecord[]; removed: readonly string[]; changed: readonly EngineObservationRecord[];
  refs?: readonly {recordId:string;ref:string}[]; order?: readonly string[];
}>;
/** One element a geometry read reports: its ref, a short label (tag, id, first class, start of its text; untrusted page
 * content) and its box in document CSS pixels, plus the facts that made it reported. */
export type EngineGeometryElement = Readonly<{ ref: string; label: string; box: Readonly<{ x: number; y: number; width: number; height: number }>;
  left?: number; right?: number; scrollWidth?: number; clientWidth?: number; scrollHeight?: number; clientHeight?: number; overflow?: string; ellipsis?: true;
  loading?: string; complete?: boolean }>;
type EngineGeometryList = Readonly<{ count: number; items: readonly EngineGeometryElement[] }>;
/** observe mode geometry: bounded layout facts for responsive checks. Lists keep at most 12 entries; counts are exact. */
export type EngineGeometry = Readonly<{
  /** Layout viewport (without a classic scrollbar) and scroll position, CSS pixels. */
  viewport: Readonly<{ width: number; height: number }>; scroll: Readonly<{ x: number; y: number }>;
  document: Readonly<{ scrollWidth: number; scrollHeight: number }>;
  /** The page scrolls sideways: document scrollWidth is wider than the viewport. */
  horizontalOverflow: boolean;
  /** The scope element, when one was given, with its own scrollWidth and clientWidth. */
  scope?: EngineGeometryElement;
  /** Outermost shown elements extending past the viewport's left or right edge, not clipped by an ancestor (1 px helpers and off-canvas fixed drawers left out). */
  wider: EngineGeometryList;
  /** Shown elements whose own text runs past their box (scrollWidth or scrollHeight beyond client size); ellipsis when the page truncates it on purpose. */
  clippedText: EngineGeometryList;
  /** Shown images, and those not loaded (still loading, failed, or lazy and not yet requested). */
  images: Readonly<{ count: number; notLoaded: EngineGeometryList }>;
  /** Pairs of unrelated text boxes or form fields that intersect by more than 2 px each way; fixed and sticky layers are left out. */
  overlaps: Readonly<{ count: number; items: readonly Readonly<{ a: EngineGeometryElement; b: EngineGeometryElement; width: number; height: number }>[]; truncated?: true }>;
  /** Every element in scope was examined. */
  complete: boolean;
}>;
export type EngineObservation =
  | Readonly<{ state: "none" }>
  | Readonly<{ state: "unavailable"; errorCode: EngineErrorCode; /** Which condition failed and whether a retry can help. */ detail?: string }>
  | Readonly<{ state: "available" | "incomplete"; trust: "untrusted_page_content";
      scope: "target" | "page" | "document" | "dialog"; snapshotId?: string; expiredSnapshots?: readonly string[];
      page?: EnginePageStamp; incompleteReason?: "output_limit" | "work_limit" | "rendered_subset" | "evidence_unavailable";
      title?: string; url?: string;
      newPages?: readonly (EnginePageStamp & {openerPageId?:string;selected:boolean;title?:string;url?:string})[];
      newPagesIncomplete?: boolean;
      navigation?: Readonly<{ state: "pending"; url?: string }>;
      /** The page or one of its frames is still loading; observe again for its content. */
      loading?: true;
      /** A read scope matched this many elements; the first in page order was read. */
      scopeMatches?: number;
      /** The read scope is not rendered (hidden or collapsed), so it has no text; show or expand it, then read again. */
      scopeHidden?: true;
      /** A fixed layer covers the page (a promotion, consent or sign-up prompt without dialog semantics); its controls come first. */
      cover?: Readonly<{ text: string }>;
      /** observe mode focus: whether an element has focus and how it shows it. nodes[0] is that element. Untrusted page content. */
      focus?: Readonly<{ found: boolean; inFrame?: boolean; focusVisible?: boolean; outline?: Readonly<{ style: string; width: string; color: string; offset: string }>; boxShadow?: string }>;
      geometry?: EngineGeometry;
      /** observe with point: what a click_at there presses, as its receipt names it; geometry.scope has its ref. */
      hit?: NonNullable<EngineStepFacts["hit"]>;
      dialog?: Readonly<{ dialogId: string; type: "alert" | "confirm" | "prompt" | "beforeunload"; message: string }>;
      nodes: readonly EngineFieldView[]; records?: readonly EngineObservationRecord[]; delta?: EngineObservationDelta; text?: string; cursor?: string; complete?: boolean; imageData?: string; mimeType?: string;
      provenance?: Readonly<{ pageId: string; documentGeneration: number; captureId: string; /** The point asked about. */ x?: number; y?: number; viewport: Readonly<{ width: number; height: number }>; clip: Readonly<{ x: number; y: number; width: number; height: number }>;
        /** Image pixels per page CSS pixel, when below 1. */ scale?: number; maskDisposition: "mask_applied" | "mask_not_configured" | "mask_not_applicable" }> }>;
export type EngineReceipt = Readonly<{
  sessionId: string; commandId: number; state: "finished"; reason: EngineFinish;
  dispatch: EngineDispatch; postcondition: EnginePostcondition; nextCommandId: number;
  page: EnginePageStamp; steps: readonly EngineStepReceipt[]; stoppedAt?: number;
  /** With errorCode: why the command was rejected or failed and what to do next (may quote untrusted page content). */
  errorCode?: EngineErrorCode; detail?: string; observation: EngineObservation;
  /** The page stopped responding; the session reopened its last address in a new page with the same sign-in. */
  pageRestarted?: { pageId: string; url?: string };
}>;
export type EngineCommandState = Readonly<{
  commandId: number; state: "queued" | "running" | "reconciling"; dispatch: EngineDispatch;
}> | EngineReceipt;
export const ENGINE_LIMITS = Object.freeze({
  queueItems: 32, queueBytes: 1024 * 1024, terminalRecords: 256, terminalTtlMs: 600_000,
  batchSteps: 32, defaultTimeoutMs: 20_000, maxTimeoutMs: 120_000,
  defaultOutputBytes: 8192, maxOutputBytes: 65536, maxInputPrimitives: 256,
  // Image blocks carry base64 pixels rather than model-readable text.
  defaultScreenshotBytes: 4 * 1024 * 1024, maxScreenshotBytes: 4 * 1024 * 1024,
});

export function exactObject(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new EngineError("invalid_arguments");
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some(key => !keys.includes(key))) throw new EngineError("invalid_arguments");
  return record;
}
export function boundedString(value: unknown, max: number, empty = false): string {
  if (typeof value !== "string" || (!empty && !value.length) || value.length > max || value.includes("\0")) {
    throw new EngineError("invalid_arguments");
  }
  return value;
}
export function boundedInteger(value: unknown, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || Number(value) < min || Number(value) > max) throw new EngineError("invalid_arguments");
  return Number(value);
}
const NOT_CSS = /:(?:has-text|text|text-is|text-matches|contains|nth-match)\(|:visible\b|>>|^\s*(?:text|xpath|role|css)=|^\s*\/\//u;
export function parseEngineTarget(raw: unknown): EngineTarget {
  const value = exactObject(raw, ["kind", "ref", "snapshotId", "selector", "role", "name", "exact"]);
  if (value.kind === "ref") {
    const ref = exactObject(raw, ["kind", "ref", "snapshotId"]);
    return Object.freeze({ kind: "ref", ref: boundedString(value.ref, 120), ...(ref.snapshotId === undefined ? {} : { snapshotId: boundedString(ref.snapshotId, 120) }) });
  }
  if (value.kind === "selector") {
    exactObject(raw, ["kind", "selector"]);
    // Playwright's and jQuery's own additions are never CSS; what is quoted is a value and may hold anything.
    if (typeof value.selector === "string" && NOT_CSS.test(value.selector.replace(/"[^"]*"|'[^']*'/gu, "\"\""))) throw new EngineError("invalid_arguments", undefined,
      `Selector ${JSON.stringify(value.selector.slice(0, 80))} is not valid CSS (:has-text(), text=, xpath= and >> are not CSS). Name the element by its text: {"kind":"semantic","role":"button","name":"Save","exact":false}, or use a CSS selector or a ref.`);
    return Object.freeze({ kind: "selector", selector: boundedString(value.selector, 1024) });
  }
  if (value.kind === "semantic") {
    exactObject(raw, ["kind", "role", "name", "exact"]);
    if (value.exact !== undefined && typeof value.exact !== "boolean") throw new EngineError("invalid_arguments");
    return Object.freeze({ kind: "semantic", role: boundedString(value.role, 80), name: boundedString(value.name, 1024, true), exact: value.exact !== false });
  }
  throw new EngineError("invalid_arguments");
}
function parseFill(raw: unknown): EngineFill {
  const value = exactObject(raw, ["kind", "target", "value"]);
  if (value.kind !== "fill") throw new EngineError("unsupported_capability");
  return Object.freeze({ kind: "fill", target: parseEngineTarget(value.target), value: boundedString(value.value, 65536, true) });
}
function parseType(raw: unknown): EngineType {
  const value = exactObject(raw, ["kind", "target", "value"]);
  if (value.kind !== "type") throw new EngineError("unsupported_capability");
  return Object.freeze({ kind: "type", target: parseEngineTarget(value.target), value: boundedString(value.value, 65536, true) });
}
function parseClear(raw: unknown): EngineClear {
  const value = exactObject(raw, ["kind", "target"]);
  if (value.kind !== "clear") throw new EngineError("unsupported_capability");
  return Object.freeze({ kind: "clear", target: parseEngineTarget(value.target) });
}
function parseEdit(raw:unknown):EngineEdit {
  const value=exactObject(raw,['kind','target','match','replacement','prefix','suffix','occurrence']);
  return Object.freeze({kind:'edit',target:parseEngineTarget(value.target),match:boundedString(value.match,4096),replacement:boundedString(value.replacement,65536,true),
    ...(value.prefix===undefined?{}:{prefix:boundedString(value.prefix,4096,true)}),
    ...(value.suffix===undefined?{}:{suffix:boundedString(value.suffix,4096,true)}),
    ...(value.occurrence===undefined?{}:{occurrence:boundedInteger(value.occurrence,1,65536)})});
}
function wrongWait(why: string): EngineError {
  return new EngineError("invalid_arguments", undefined, `A wait is refused: ${why}. Examples: {"kind":"wait_for","text":"Saved","timeoutMs":8000}, {"kind":"wait_for","ms":2000}, {"kind":"wait_for","state":"settled"}.`);
}
function parseWaitFor(raw: unknown): EngineWaitFor {
  const value = exactObject(raw, ["url", "title", "text", "target", "value", "state", "timeoutMs", "ms", "keepWaiting"]);
  if (value.keepWaiting !== undefined && typeof value.keepWaiting !== "boolean") throw new EngineError("invalid_arguments");
  if (value.ms !== undefined) {
    if (Object.keys(value).some(key => key !== "ms" && key !== "keepWaiting")) throw wrongWait("ms alone waits that long, with only keepWaiting beside it; for a condition give timeoutMs instead of ms");
    return Object.freeze({ ms: boundedInteger(value.ms, 1, 120_000), ...(value.keepWaiting === true ? { keepWaiting: true as const } : {}) });
  }
  if (value.state === "settled") {
    if (Object.keys(value).some(key => key !== "state" && key !== "timeoutMs")) throw wrongWait("state \"settled\" waits for the page alone: only timeoutMs goes with it");
    return Object.freeze({ state: "settled", ...(value.timeoutMs === undefined ? {} : { timeoutMs: boundedInteger(value.timeoutMs, 1, 120_000) }) });
  }
  const output: Record<string, unknown> = value.keepWaiting === true ? { keepWaiting: true } : {};
  for (const key of ["url", "title", "text", "value"] as const) {
    if (value[key] !== undefined) output[key] = boundedString(value[key], 1024, key === "value");
  }
  if (value.target !== undefined) output.target = parseEngineTarget(value.target);
  if (value.state !== undefined && (typeof value.state !== "string" || !(ENGINE_WAIT_STATES as readonly string[]).includes(value.state))) throw new EngineError("invalid_arguments");
  if (value.state !== undefined) output.state = value.state;
  if (value.timeoutMs !== undefined) output.timeoutMs = boundedInteger(value.timeoutMs, 1, 120_000);
  // Without a target a state applies to text: hidden or detached waits for the text to go away.
  if (value.state !== undefined && value.target === undefined && !(value.text !== undefined && (value.state === "hidden" || value.state === "detached"))) throw wrongWait(`state ${JSON.stringify(value.state)} needs the element as target`);
  if ((value.state === "value") !== (value.value !== undefined)) throw wrongWait("value and state \"value\" go together, with a target");
  if (value.target === undefined && value.url === undefined && value.title === undefined && value.text === undefined) throw wrongWait("nothing to wait for");
  return Object.freeze(output as EngineWaitFor);
}
function parseClick(raw: unknown): EngineClick {
  const value = exactObject(raw, ["kind", "target", "waitFor", "button", "clickCount", "modifiers"]);
  if (value.kind !== "click") throw new EngineError("unsupported_capability");
  return Object.freeze({ kind: "click", target: parseEngineTarget(value.target), ...parsePointer(value), ...(value.waitFor === undefined ? {} : { waitFor: parseWaitFor(value.waitFor) }) });
}
function parsePointer(value: Record<string, unknown>): EnginePointer {
  const { button, clickCount, modifiers } = value;
  if (button !== undefined && button !== "left" && button !== "right" && button !== "middle") throw new EngineError("invalid_arguments");
  if (modifiers !== undefined && (!Array.isArray(modifiers) || new Set(modifiers).size !== modifiers.length || modifiers.some(key => !ENGINE_MODIFIERS.includes(key)))) throw new EngineError("invalid_arguments");
  return { ...(button === undefined ? {} : { button }), ...(clickCount === undefined ? {} : { clickCount: boundedInteger(clickCount, 1, 3) }), ...(modifiers === undefined ? {} : { modifiers: Object.freeze([...modifiers as NonNullable<EnginePointer["modifiers"]>]) }) };
}
export function parseCapturePoint(raw: unknown): EngineCapturePoint {
  const { captureId, x, y } = exactObject(raw, ["captureId", "x", "y"]);
  if (typeof x !== "number" || !Number.isFinite(x) || typeof y !== "number" || !Number.isFinite(y)) throw new EngineError("invalid_arguments");
  return Object.freeze({ captureId: boundedString(captureId, 120), x, y });
}
function parseClickAt(raw: unknown): EngineClickAt {
  const value = exactObject(raw, ["kind", "captureId", "x", "y", "expectedRef", "clickCount", "button", "modifiers", "waitFor"]);
  if (value.kind !== "click_at" && value.kind !== "move") throw new EngineError("invalid_arguments");
  if (value.kind === "move" && (value.expectedRef !== undefined || value.clickCount !== undefined || value.button !== undefined || value.modifiers !== undefined)) throw new EngineError("invalid_arguments");
  return Object.freeze({ kind: value.kind, ...parseCapturePoint({ captureId: value.captureId, x: value.x, y: value.y }),
    ...(value.expectedRef === undefined ? {} : { expectedRef: boundedString(value.expectedRef, 120) }), ...parsePointer(value), ...(value.waitFor === undefined ? {} : { waitFor: parseWaitFor(value.waitFor) }) });
}
function parseSelect(raw: unknown): EngineSelect {
  const value = exactObject(raw, ["kind", "target", "value"]);
  if (value.kind !== "select") throw new EngineError("unsupported_capability");
  return Object.freeze({ kind: "select", target: parseEngineTarget(value.target), value: boundedString(value.value, 65536, true) });
}
function parsePress(raw: unknown): EnginePress {
  const value = exactObject(raw, ["kind", "target", "keys", "text"]);
  if (value.kind !== "press") throw new EngineError("unsupported_capability");
  const keys = value.keys === undefined ? undefined : (() => {
    if (!Array.isArray(value.keys) || !value.keys.length || value.keys.length > 8) throw new EngineError("invalid_arguments");
    return Object.freeze(value.keys.map(key => boundedString(key, 80)));
  })();
  const text = value.text === undefined ? undefined : boundedString(value.text, 65536, true);
  if (!keys && text === undefined) throw new EngineError("invalid_arguments");
  return Object.freeze({ kind: "press", ...(value.target === undefined ? {} : { target: parseEngineTarget(value.target) }), ...(keys ? { keys } : {}), ...(text === undefined ? {} : { text }) });
}
function parseScroll(raw: unknown): EngineScroll {
  const given = exactObject(raw, ["kind", "x", "y", "target", "at"]);
  // A target alone is brought into view.
  const value = given.target !== undefined && given.x === undefined && given.y === undefined ? { ...given, x: 0, y: 0 } : given;
  if (value.kind !== "scroll" || typeof value.x !== "number" || !Number.isFinite(value.x) || typeof value.y !== "number" || !Number.isFinite(value.y)) throw new EngineError("invalid_arguments");
  if (value.at !== undefined && value.target !== undefined) throw new EngineError("invalid_arguments");
  return Object.freeze({ kind: "scroll", x: value.x, y: value.y, ...(value.target === undefined ? {} : { target: parseEngineTarget(value.target) }),
    ...(value.at === undefined ? {} : { at: parseCapturePoint(value.at) }) });
}
function parseNavigate(raw: unknown): EngineNavigate {
  const value = exactObject(raw, ["kind", "url"]);
  if (value.kind !== "navigate") throw new EngineError("unsupported_capability");
  return Object.freeze({ kind: "navigate", url: normalizeEngineUrl(value.url) });
}
function parseHistory(raw: unknown): EngineHistory {
  const value = exactObject(raw, ["kind"]);
  if (value.kind !== "back" && value.kind !== "forward" && value.kind !== "reload") throw new EngineError("unsupported_capability");
  return Object.freeze({ kind: value.kind });
}
/** A wait is written like every other action: `{ kind: "wait_for", target, state }`, or with url, title or text. */
function parseWait(raw: unknown): EngineWait {
  const { kind, ...condition } = exactObject(raw, ["kind", "url", "title", "text", "target", "value", "state", "timeoutMs", "ms", "keepWaiting"]);
  if (kind !== "wait_for") throw new EngineError("unsupported_capability");
  return Object.freeze({ kind: "wait_for", waitFor: parseWaitFor(condition) });
}
/** Every field some action takes; each kind then checks its own. */
const ACTION_FIELDS = ["kind", "target", "value", "waitFor", "state", "title", "timeoutMs", "ms", "keepWaiting", "keys", "text", "x", "y", "url", "captureId", "wait_for", "to", "dialogId", "promptText", "button", "clickCount", "files", "width", "height", "match", "replacement", "prefix", "suffix", "occurrence", "at", "modifiers", "path", "expectedRef"];
function parseInputAction(raw: unknown): EngineInputAction {
  const value = exactObject(raw, ACTION_FIELDS);
  if(value.kind==='resize'){
    exactObject(raw,['kind','width','height']);
    return Object.freeze({kind:'resize',width:boundedInteger(value.width,320,7680),height:boundedInteger(value.height,240,4320)});
  }
  if(value.kind==='set_files'){
    exactObject(raw,['kind','target','files']);
    if(!Array.isArray(value.files)||value.files.length<1||value.files.length>8)throw new EngineError('invalid_arguments');
    return Object.freeze({kind:'set_files',target:parseEngineTarget(value.target),files:Object.freeze(value.files.map(file=>boundedString(file,32768)))});
  }
  if (value.kind === "hover") {
    exactObject(raw, ["kind", "target", "waitFor"]);
    return Object.freeze({ kind: "hover", target: parseEngineTarget(value.target), ...(value.waitFor === undefined ? {} : { waitFor: parseWaitFor(value.waitFor) }) });
  }
  if (value.kind === "check" || value.kind === "uncheck") {
    exactObject(raw, ["kind", "target"]);
    return Object.freeze({ kind: value.kind, target: parseEngineTarget(value.target) });
  }
  if (value.kind === "drag") {
    if (value.path !== undefined) {
      const { captureId, path } = exactObject(raw, ["kind", "captureId", "path", "waitFor"]);
      if (!Array.isArray(path) || path.length < 2 || path.length > 32) throw new EngineError("invalid_arguments");
      return Object.freeze({ kind: "drag", captureId: boundedString(captureId, 120), ...(value.waitFor === undefined ? {} : { waitFor: parseWaitFor(value.waitFor) }),
        path: Object.freeze(path.map(item => {
          const { x, y } = exactObject(item, ["x", "y"]);
          if (typeof x !== "number" || !Number.isFinite(x) || typeof y !== "number" || !Number.isFinite(y)) throw new EngineError("invalid_arguments");
          return Object.freeze({ x, y });
        })) });
    }
    exactObject(raw, ["kind", "target", "to", "waitFor"]);
    return Object.freeze({ kind: "drag", target: parseEngineTarget(value.target), to: parseEngineTarget(value.to), ...(value.waitFor === undefined ? {} : { waitFor: parseWaitFor(value.waitFor) }) });
  }
  if (value.kind === "dialog_accept" || value.kind === "dialog_dismiss") {
    exactObject(raw, ["kind", "dialogId", ...(value.kind === "dialog_accept" ? ["promptText"] : [])]);
    return Object.freeze({ kind: value.kind, ...(value.dialogId === undefined ? {} : { dialogId: boundedString(value.dialogId, 120) }), ...(value.promptText === undefined ? {} : { promptText: boundedString(value.promptText, 65536, true) }) });
  }
  if (value.kind === "close_page") { exactObject(raw, ["kind"]); return Object.freeze({ kind: "close_page" }); }
  if (value.kind === "fill") return parseFill(raw);
  if (value.kind === "type") return parseType(raw);
  if (value.kind === "clear") return parseClear(raw);
  if (value.kind === "edit") return parseEdit(raw);
  if (value.kind === "click") return parseClick(raw);
  if (value.kind === "click_at" || value.kind === "move") return parseClickAt(raw);
  if (value.kind === "select") return parseSelect(raw);
  if (value.kind === "press") return parsePress(raw);
  if (value.kind === "scroll") return parseScroll(raw);
  if (value.kind === "navigate") return parseNavigate(raw);
  if (value.kind === "back" || value.kind === "forward" || value.kind === "reload") return parseHistory(raw);
  if (value.kind === "wait_for") return parseWait(raw);
  throw new EngineError("unsupported_capability");
}
const OBSERVE_KINDS = ["local", "screenshot", "document", "none"] as const;
/** What comes back after the action: a kind alone, or `{ kind: "screenshot", scale }`, `{ kind: "document", scope }`. */
function parseObserve(raw: unknown): Pick<EngineCommand, "observe" | "view"> {
  if (raw === undefined) return { observe: "local" };
  const given = typeof raw === "string" ? { kind: raw } : exactObject(raw, ["kind", "fullPage", "clip", "scale", "scope"]);
  const { kind, ...options } = given as Record<string, unknown>;
  if (!OBSERVE_KINDS.some(known => known === kind)) throw new EngineError("invalid_arguments");
  const allowed = kind === "screenshot" ? ["fullPage", "clip", "scale"] : kind === "document" ? ["scope"] : [];
  const extra = Object.keys(options).find(key => !allowed.includes(key));
  if (extra) throw new EngineError("invalid_arguments", undefined, `observe ${String(kind)} takes ${allowed.join(", ") || "no options"}, not ${extra}.`);
  const view = { ...parsePictureOptions(options), ...(options.scope === undefined ? {} : { scope: parseEngineTarget(options.scope) }) };
  return { observe: kind as EngineCommand["observe"], ...(Object.keys(view).length ? { view: Object.freeze(view) } : {}) };
}
/** Which picture: the full page, a clip in page CSS pixels, and its size against the page. */
export function parsePictureOptions(raw: { fullPage?: unknown; clip?: unknown; scale?: unknown }): Omit<EngineView, "scope"> {
  if (raw.fullPage !== undefined && typeof raw.fullPage !== "boolean") throw new EngineError("invalid_arguments");
  if (raw.scale !== undefined && !(typeof raw.scale === "number" && raw.scale >= 0.1 && raw.scale <= 1)) throw new EngineError("invalid_arguments");
  let clip: EngineView["clip"];
  if (raw.clip !== undefined) {
    const { x, y, width, height } = exactObject(raw.clip, ["x", "y", "width", "height"]);
    const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
    if (!finite(x) || !finite(y) || !finite(width) || !finite(height) || x < 0 || y < 0 || width <= 0 || height <= 0) throw new EngineError("invalid_arguments");
    clip = Object.freeze({ x, y, width, height });
  }
  return { ...(raw.fullPage === true ? { fullPage: true as const } : {}), ...(clip ? { clip } : {}), ...(raw.scale === undefined || raw.scale === 1 ? {} : { scale: raw.scale as number }) };
}
/** The least maxBytes that always holds a receipt of this many steps. */
export function receiptBytes(steps: number): number { return 1536 + steps * 192; }
export function parseEngineCommand(raw: unknown): EngineCommand {
  const input = exactObject(raw, ["commandId", "pageId", "action", "timeoutMs", "observe", "maxBytes", "afterPrevious"]);
  const value = exactObject(input.action, [...ACTION_FIELDS, "steps"]);
  let action: EngineAction;
  if (value.kind === "sequence") {
    exactObject(value, ["kind", "steps"]);
    if (!Array.isArray(value.steps) || !value.steps.length || value.steps.length > ENGINE_LIMITS.batchSteps) throw new EngineError("invalid_arguments");
    action = Object.freeze({ kind: "sequence", steps: Object.freeze(value.steps.map(parseInputAction)) });
  } else action = parseInputAction(input.action);
  const observe = parseObserve(input.observe);
  if (input.afterPrevious !== undefined && typeof input.afterPrevious !== "boolean") throw new EngineError("invalid_arguments");
  const maxBytes = boundedInteger(input.maxBytes ?? ENGINE_LIMITS.defaultOutputBytes, 2048, ENGINE_LIMITS.maxOutputBytes);
  // Bounded host fields and one small step record per input; reserve before input.
  if (maxBytes < receiptBytes(action.kind === "sequence" ? action.steps.length : 1)) throw new EngineError("output_budget");
  return Object.freeze({ commandId: boundedInteger(input.commandId, 1, Number.MAX_SAFE_INTEGER),
    ...(input.pageId === undefined ? {} : { pageId: boundedString(input.pageId, 120) }), action,
    timeoutMs: input.timeoutMs === undefined ? defaultCommandTimeout(action) : boundedInteger(input.timeoutMs, 1, ENGINE_LIMITS.maxTimeoutMs),
    ...observe, maxBytes, ...(input.afterPrevious === true ? { afterPrevious: true as const } : {}) });
}
/** A command without its own timeout gets the default plus the time its waits ask for, so a long wait is not cut short. */
function defaultCommandTimeout(action: EngineAction): number {
  const steps = action.kind === "sequence" ? action.steps : [action];
  const waits = steps.reduce((total, step) => total + ((step.kind === "wait_for" ? step.waitFor.ms ?? step.waitFor.timeoutMs : "waitFor" in step ? step.waitFor?.ms ?? step.waitFor?.timeoutMs : undefined) ?? 0), 0);
  // Each step may wait for its own target.
  return Math.min(ENGINE_LIMITS.defaultTimeoutMs + 5_000 * (steps.length - 1) + waits, ENGINE_LIMITS.maxTimeoutMs);
}
/** A sign-in site as a host gives it: a bare lower-case host name, no scheme, port, path or wildcard. */
export function signInSiteName(raw: unknown): string {
  const site = typeof raw === "string" ? raw.toLowerCase() : "";
  let host: string;
  try { host = new URL(`https://${site}/`).hostname; } catch { throw new EngineError("invalid_arguments"); }
  if (!site || site.length > 253 || host !== site || !/^[a-z0-9.-]+$/u.test(site) || site.startsWith(".") || site.endsWith(".")) throw new EngineError("invalid_arguments");
  return site;
}
export function normalizeEngineUrl(raw: unknown): string {
  const text = boundedString(raw, 8192);
  let url: URL;
  try { url = new URL(text); } catch { throw new EngineError("invalid_arguments"); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new EngineError("invalid_arguments", undefined, `Only http and https pages open, not ${url.protocol} addresses. Serve a local file over http to see it.`);
  if (url.username || url.password) throw new EngineError("invalid_arguments");
  return url.href;
}
