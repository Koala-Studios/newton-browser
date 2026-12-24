import { type EngineView, type EngineControlQuery, type EngineStepFacts, ENGINE_LIMITS, EngineError, signInSiteName, boundedInteger, engineErrorCode, engineErrorDetail, parseEngineCommand, readObservationBudget, receiptObservationBudget, type EngineObservationBudget, type EngineCommand, type EngineCommandState,
  type EngineInputAction, type EngineHostFill, type EngineSignInFieldResult, parseEngineTarget, boundedString, type EngineObservation, type EngineObservationRecord, type EnginePageStamp, type EnginePostcondition, type EngineReceipt, type EngineStepReceipt, type EngineTarget } from "@newton-browser/core";
import { CommandContext, engineClock, type EngineClock } from "./command-context.ts";
import { CommandStore, type CommandRecord } from "./command-store.ts";
import {encodeEngineResult,type EngineRecordShape,type EngineObservationDelta} from '@newton-browser/core';
import { SessionWatches } from "./session-watch.ts";

// The receipt budget reserves room for the longest detail a failure after the actions can add.
const LONGEST_LATE_DETAIL=[engineErrorDetail("timed_out"),engineErrorDetail("cancelled"),engineErrorDetail("evidence_unavailable"),engineErrorDetail("cleanup_uncertain")].reduce((a,b)=>a.length>=b.length?a:b);

const postconditionKind=(action:EngineInputAction):Exclude<EnginePostcondition,{state:'not_requested'}>['kind']=>
  action.kind==='set_files'?'files':action.kind==='resize'?'viewport':
  ['navigate','back','forward','reload'].includes(action.kind)?'navigation':
  ['fill','type','clear','edit','select','press','sign_in_fill'].includes(action.kind)?'value':
  action.kind==='wait_for'||(('waitFor' in action)&&action.waitFor)?'condition':'visible';

/** The last screenshot given out; `inView` when it is the page as it was in view, not a part of it or all of it. */
export type LatestPicture = Readonly<{ captureId: string; pageId: string; inView: boolean }>;
export interface EngineExecutor {
  readonly latestPicture?: LatestPicture | undefined;
  bindPage(pageId?: string): EnginePageStamp;
  /** `host` carries host-only values (a saved sign-in fill) beside the command; it is never part of the command. */
  act(context: CommandContext, page: EnginePageStamp, action: EngineInputAction, host?: EngineHostFill): Promise<EnginePostcondition>;
  /** What the last act met (the element a click_at hit, a navigation it started), once; undefined when nothing. */
  takeStepFacts?(): EngineStepFacts | undefined;
  observe(context: CommandContext, page: EnginePageStamp, budget: EngineObservationBudget, recordMode?: boolean, scope?: EngineTarget, query?: EngineControlQuery): Promise<EngineObservation>;
  observeAfterAction?(context: CommandContext, page: EnginePageStamp, budget: EngineObservationBudget): Promise<EngineObservation>;
  readyPage?(context: CommandContext, page: EnginePageStamp): Promise<{ page: EnginePageStamp } | { observation: EngineObservation }>;
  readRecords?(context:CommandContext,page:EnginePageStamp,budget:EngineObservationBudget,shape:EngineRecordShape,scope?:EngineTarget,query?:EngineControlQuery):Promise<EngineObservation>;
  readDocument?(context: CommandContext, page: EnginePageStamp, budget: EngineObservationBudget, cursor?: string, scope?: EngineTarget): Promise<EngineObservation>;
  screenshot?(context: CommandContext, page: EnginePageStamp, budget: EngineObservationBudget, options: unknown): Promise<EngineObservation>;
  screenshotAfterAction?(context: CommandContext, page: EnginePageStamp, view?: EngineView): Promise<EngineObservation>;
  /** The focused element, across frames and shadow roots, with its focus-visible state and focus indicator styles. */
  readFocus?(context: CommandContext, page: EnginePageStamp, budget: EngineObservationBudget): Promise<EngineObservation>;
  /** Bounded layout facts of the scope or page: boxes past the viewport, text past its box, images not loaded, overlaps. */
  readGeometry?(context: CommandContext, page: EnginePageStamp, budget: EngineObservationBudget, scope?: EngineTarget): Promise<EngineObservation>;
  /** The scope's (or page's) whole redacted text, as a document read takes it, without keeping a snapshot. For watches. */
  readText?(context: CommandContext, page: EnginePageStamp, scope?: EngineTarget): Promise<EngineObservation>;
  /** Called on each page event that can change what it shows; returns the unsubscribe. */
  onChange?(listener: () => void): () => void;
  /** Replace a page whose renderer stopped answering with a new page at its last address, keeping the browser and identity. */
  recover?(page: EnginePageStamp): Promise<{ pageId: string; url?: string } | undefined>;
  /** Must close the exact owned runtime, or revoke/detach a borrowed claim. Never await this queue. */
  close(): Promise<void>;
}
interface QueueItem { kind: "command"; command: EngineCommand; page: EnginePageStamp; record: CommandRecord; bytes: number; context: CommandContext; host?: EngineHostFill; picture?: boolean; }
interface ReadItem { kind: "read"; page: EnginePageStamp; maxBytes: number; bytes: number; context: CommandContext; mode?: "document" | "screenshot" | "records" | "focus" | "geometry" | "text"; recordShape?:EngineRecordShape; cursor?: string; previousSnapshotId?: string; scope?: EngineTarget; query?: EngineControlQuery; options?: unknown; beforeRead?: () => void; complete(value: EngineObservation): void; }

export class SessionEngine {
  readonly sessionId: string;
  private readonly executor: EngineExecutor;
  private readonly clock: EngineClock;
  private readonly store: CommandStore;
  private readonly queue: (QueueItem | ReadItem)[] = [];
  private bytes = 0;
  private operator: string | undefined;
  private active: { item: QueueItem | ReadItem; context: CommandContext } | undefined;
  private admission: "open" | "closed" | "quarantined" = "open";
  private stopping: Promise<void> | undefined;
  private readonly reconciliationMs: number;
  private readonly signInResults = new WeakMap<CommandRecord, EngineSignInFieldResult[]>();
  private readonly recordSnapshots = new Map<string, { page: EnginePageStamp; scope: string; records: readonly EngineObservationRecord[]; complete: boolean }>();
  /** browser.watch: parts of pages this session watches for changes. */
  readonly watches: SessionWatches;

  constructor(sessionId: string, executor: EngineExecutor, options: { clock?: EngineClock; reconciliationMs?: number; nextCommandId?: number } = {}) {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(sessionId)) throw new EngineError("invalid_arguments");
    this.sessionId = sessionId; this.executor = executor;
    this.clock = options.clock ?? engineClock; this.store = new CommandStore(this.clock, (options.nextCommandId ?? 1) - 1);
    this.reconciliationMs = options.reconciliationMs ?? 250;
    this.watches = new SessionWatches({
      read: (pageId, scope) => this.readText(pageId, scope),
      bindPage: pageId => this.executor.bindPage(pageId),
      ...(executor.onChange ? { onChange: (listener: () => void) => executor.onChange!(listener) } : {}),
    }, this.clock);
  }
  /** Whether the caller's last look at the page was a picture, and whether its last call was an action that did not bring one. */
  private looksAtPictures = false;
  private actedBlind = false;
  private pictureHints = 0;
  /** Said once a session: a picture taken right after an action could have come with it. */
  pictureHint(): string | undefined {
    if (!this.actedBlind || this.pictureHints) return undefined;
    this.pictureHints++;
    return "To see what an action did, put observe: \"screenshot\" in its command: the picture comes with the receipt, without this call. {kind: \"screenshot\", scale, fullPage, clip} there takes this call's options.";
  }
  get nextCommandId(): number { return this.store.nextId; }
  get latestPicture(): LatestPicture | undefined { return this.executor.latestPicture; }
  get state(): string { return this.admission; }
  /** Nothing running or queued, no watch open and no person at the controls. */
  get idle(): boolean { return this.active === undefined && !this.queue.length && this.operator === undefined && !this.watches.open; }
  command(id: number, cancel = false): EngineCommandState {
    const state = this.store.get(id);
    if (cancel && state.state !== "finished") {
      if (this.active?.item.kind === "command" && this.active.item.record.id === id) this.active.context.cancel();
      else {
        const index = this.queue.findIndex(item => item.kind === "command" && item.record.id === id);
        if (index !== -1) {
          const item = this.queue.splice(index, 1)[0]!; this.bytes -= item.bytes;
          item.context.cancel(); item.context.dispose();
          if (item.kind === "command") { item.record.complete(this.cancelled(item)); if (item.host) item.host.values.length = 0; }
        }
      }
    }
    if (this.active?.item.kind === "command" && this.active.item.record.id === id) return { commandId: id, state: state.state === "reconciling" ? "reconciling" : "running", dispatch: this.active.context.dispatch };
    return this.store.get(id);
  }
  submit(raw: unknown): Promise<EngineReceipt> {
    const command = parseEngineCommand(raw);
    const last = command.action.kind === "sequence" ? command.action.steps.at(-1)! : command.action;
    // A scroll is made to see what comes into view: a caller working from pictures gets the next one with it.
    const picture = (raw as { observe?: unknown }).observe === undefined && last.kind === "scroll" && this.looksAtPictures;
    const { result } = this.admit(command, undefined, picture);
    this.actedBlind = !picture && command.observe !== "screenshot";
    if (command.observe === "screenshot") this.looksAtPictures = true;
    return result;
  }
  /** Host-only: fill a saved sign-in on the selected page. The command carries only targets, which are secret and the
   * site; the values stay beside it and are cleared once it ran. `results` fills in per field as the command runs. */
  submitSignInFill(input: { commandId: number; site: string; fields: readonly { target: unknown; value: string; secret: boolean; code?: boolean }[] }): { receipt: Promise<EngineReceipt>; results: readonly EngineSignInFieldResult[] } {
    const site = signInSiteName(boundedString(input.site, 253));
    if (!Array.isArray(input.fields) || !input.fields.length || input.fields.length > 4) throw new EngineError("invalid_arguments");
    const fields = input.fields.map(field => {
      if (!field || typeof field !== "object" || typeof field.secret !== "boolean" || typeof field.value !== "string" || !field.value || field.value.length > 4096) throw new EngineError("invalid_arguments");
      if (field.code !== undefined && typeof field.code !== "boolean") throw new EngineError("invalid_arguments");
      // A code is never the secret and is only ever a short run of letters or digits.
      if (field.code === true && (field.secret || !/^[A-Za-z0-9]{4,12}$/u.test(field.value))) throw new EngineError("invalid_arguments");
      return Object.freeze({ target: parseEngineTarget(field.target), secret: field.secret, ...(field.code === true ? { code: true as const } : {}) });
    });
    const command: EngineCommand = Object.freeze({ commandId: boundedInteger(input.commandId, 1, Number.MAX_SAFE_INTEGER),
      action: Object.freeze({ kind: "sign_in_fill" as const, site, fields: Object.freeze(fields) }),
      timeoutMs: ENGINE_LIMITS.defaultTimeoutMs, observe: "none" as const, maxBytes: ENGINE_LIMITS.defaultOutputBytes });
    const results: EngineSignInFieldResult[] = [];
    const record = this.admit(command, { values: input.fields.map(field => field.value), results });
    // A repeated request joins the first one: its outcome, never a second fill.
    const known = this.signInResults.get(record);
    if (known) return { receipt: record.result, results: known };
    this.signInResults.set(record, results);
    return { receipt: record.result, results };
  }
  private admit(command: EngineCommand, host?: EngineHostFill, picture = false): CommandRecord {
    const existing = this.store.lookup(command);
    if (existing) return existing;
    // An operator has the page; model actions wait for resume. The ID is not consumed.
    if (this.operator !== undefined) throw new EngineError("operator_control");
    if (this.admission !== "open") throw new EngineError(this.admission === "closed" ? "session_closed" : "session_quarantined");
    const bytes = Buffer.byteLength(JSON.stringify(command));
    if (this.queue.length + (this.active ? 1 : 0) >= ENGINE_LIMITS.queueItems || this.bytes + bytes > ENGINE_LIMITS.queueBytes) throw new EngineError("queue_full");
    // Bind before admission: popups/selection changes must not retarget queued input.
    const page = Object.freeze({ ...this.executor.bindPage(command.pageId) });
    const record = this.store.admit(command);
    const context = new CommandContext(command.timeoutMs, this.clock);
    const item: QueueItem = { kind: "command", command, page, record, bytes, context, ...(picture ? { picture } : {}), ...(host ? { host } : {}) };
    this.queue.push(item); this.bytes += bytes;
    void context.aborted.then(() => {
      const index = this.queue.indexOf(item);
      if (index !== -1) {
        this.queue.splice(index, 1); this.bytes -= bytes; context.dispose();
        record.complete({ ...this.cancelled(item), reason: context.cancellation!, errorCode: context.cancellation! });
        if (item.host) item.host.values.length = 0;
      }
    });
    this.pump();
    return record;
  }
  observe(options: { pageId?: string; maxBytes?: number; timeoutMs?: number; mode?: "controls" | "document" | "records" | "focus" | "geometry"; recordShape?:EngineRecordShape; cursor?: string; previousSnapshotId?: string; scope?: EngineTarget; query?: EngineControlQuery; beforeRead?: () => void } = {}): Promise<EngineObservation> {
    if(options.recordShape!==undefined&&(options.mode!=='records'||!['controls','links','table','form'].includes(options.recordShape)))throw new EngineError('invalid_arguments');
    if (this.admission !== "open") throw new EngineError("session_closed");
    if (this.queue.length + (this.active ? 1 : 0) >= ENGINE_LIMITS.queueItems) throw new EngineError("queue_full");
    this.looksAtPictures = false; this.actedBlind = false;
    const maxBytes = boundedInteger(options.maxBytes ?? 8192, 2048, 65536);
    const page = this.executor.bindPage(options.pageId);
    const context = new CommandContext(boundedInteger(options.timeoutMs ?? 10000, 1, 120000), this.clock);
    let complete!: (value: EngineObservation) => void;
    const result = new Promise<EngineObservation>(resolve => { complete = resolve; });
    const item: ReadItem = { kind: "read", page, maxBytes, bytes: 0, context, complete, ...(options.mode === "document" ? { mode: "document" as const } : options.mode === "records" ? { mode: "records" as const } : options.mode === "focus" ? { mode: "focus" as const } : options.mode === "geometry" ? { mode: "geometry" as const } : {}), ...(options.cursor === undefined ? {} : { cursor: options.cursor }), ...(options.previousSnapshotId === undefined ? {} : { previousSnapshotId: options.previousSnapshotId }) };
    this.queue.push(item);
    if (options.scope) item.scope = options.scope;
    if (options.query) item.query = options.query;
    if (options.recordShape) item.recordShape=options.recordShape;
    // Runs in the lane, after earlier queued work, for example selecting the page to read.
    if (options.beforeRead) item.beforeRead = options.beforeRead;
    void context.aborted.then(() => {
      const index = this.queue.indexOf(item);
      if (index !== -1) { this.queue.splice(index, 1); context.dispose(); complete({ state: "unavailable", errorCode: context.cancellation! }); }
    });
    this.pump(); return result;
  }
  /** One bounded read of a scope's text in the lane, for a watch. */
  private readText(pageId: string, scope: EngineTarget | undefined): Promise<EngineObservation> {
    if (!this.executor.readText) return Promise.reject(new EngineError("unsupported_capability"));
    if (this.admission !== "open") return Promise.reject(new EngineError("session_closed"));
    if (this.queue.length + (this.active ? 1 : 0) >= ENGINE_LIMITS.queueItems) return Promise.resolve({ state: "unavailable", errorCode: "queue_full" });
    const page = this.executor.bindPage(pageId);
    const context = new CommandContext(10_000, this.clock);
    let complete!: (value: EngineObservation) => void;
    const result = new Promise<EngineObservation>(resolve => { complete = resolve; });
    const item: ReadItem = { kind: "read", page, maxBytes: ENGINE_LIMITS.maxOutputBytes, bytes: 0, context, complete, mode: "text", ...(scope ? { scope } : {}) };
    this.queue.push(item);
    void context.aborted.then(() => {
      const index = this.queue.indexOf(item);
      if (index !== -1) { this.queue.splice(index, 1); context.dispose(); complete({ state: "unavailable", errorCode: context.cancellation! }); }
    });
    this.pump(); return result;
  }
  screenshot(options: { pageId?: string; maxBytes?: number; timeoutMs?: number; options?: unknown } = {}): Promise<EngineObservation> {
    this.looksAtPictures = true; this.actedBlind = false;
    if (this.admission !== "open") throw new EngineError("session_closed");
    if (this.queue.length + (this.active ? 1 : 0) >= ENGINE_LIMITS.queueItems) throw new EngineError("queue_full");
    const maxBytes = boundedInteger(options.maxBytes ?? ENGINE_LIMITS.defaultScreenshotBytes, 8192, ENGINE_LIMITS.maxScreenshotBytes);
    const page = this.executor.bindPage(options.pageId);
    const context = new CommandContext(boundedInteger(options.timeoutMs ?? 30000, 1, 120000), this.clock);
    let complete!: (value: EngineObservation) => void;
    const result = new Promise<EngineObservation>(resolve => { complete = resolve; });
    const item: ReadItem = { kind: "read", page, maxBytes, bytes: 0, context, complete, mode: "screenshot", options: options.options };
    this.queue.push(item);
    void context.aborted.then(() => {
      const index = this.queue.indexOf(item);
      if (index !== -1) { this.queue.splice(index, 1); context.dispose(); complete({ state: "unavailable", errorCode: context.cancellation! }); }
    });
    this.pump(); return result;
  }
  stop(): Promise<void> {
    if (this.stopping) return this.stopping;
    this.admission = "closed";
    this.watches.endAll("session_stopped");
    this.active?.context.cancel();
    this.cancelQueued();
    // Invoke immediately, independently of any held executor promise.
    this.stopping = Promise.resolve().then(() => this.executor.close()).catch(() => {
      this.admission = "quarantined"; this.stopping = undefined; throw new EngineError("cleanup_uncertain");
    });
    return this.stopping;
  }
  private pump(): void {
    if (this.active || this.admission !== "open") return;
    const item = this.queue.shift();
    if (!item) return;
    const context = item.context;
    this.active = { item, context };
    if (item.kind === "read") { void this.runRead(item); return; }
    item.record.state = { commandId: item.record.id, state: "running", dispatch: "not_started" };
    void this.run(item, context);
  }
  /** A command written before its predecessor's result was seen runs only on a success, so a failure stops the rest. */
  private requirePrevious(commandId: number): void {
    if (commandId === 1) return;
    let previous: EngineCommandState | undefined;
    try { previous = this.store.get(commandId - 1); } catch { /* its receipt expired */ }
    if (previous?.state === "finished" && previous.reason === "completed" && (previous.postcondition.state === "met" || previous.postcondition.state === "not_requested")) return;
    throw new EngineError("previous_failed");
  }
  /** The step, its fixed wait made a whole one when what comes after it leaves the page: the caller then waits for something
   * this page cannot show, such as a save to reach the site it opens next. */
  private wholeWait(actions: readonly EngineInputAction[], index: number): EngineInputAction {
    const action = actions[index]!, pause = (step: EngineInputAction) => "waitFor" in step && step.waitFor?.ms !== undefined ? step.waitFor : undefined;
    const waitFor = pause(action);
    if (!waitFor) return action;
    const queued = this.queue.flatMap(item => item.kind !== "command" ? [] : item.command.action.kind === "sequence" ? item.command.action.steps : [item.command.action]);
    const next = [...actions.slice(index + 1), ...queued].find(step => step.kind !== "wait_for" || !pause(step));
    return next && ["navigate", "reload", "back", "forward"].includes(next.kind) ? { ...action, waitFor: { ...waitFor, keepWaiting: true } } as EngineInputAction : action;
  }
  private async run(item: QueueItem, context: CommandContext): Promise<void> {
    const steps: EngineStepReceipt[] = [];
    let observation: EngineObservation = { state: "none" };
    let postcondition: EnginePostcondition = { state: "unknown", kind: "value" };
    let failure: ReturnType<typeof engineErrorCode> | undefined;
    let failureDetail: string | undefined;
    let stoppedAt: number | undefined;
    let actionPhaseFinished = false;
    const execution = (async () => {
        const actions = item.command.action.kind === "sequence" ? item.command.action.steps : [item.command.action];
        for (let index = 0; index < actions.length; index++) {
          const mark = context.mark();
          postcondition = { state: "unknown", kind: postconditionKind(actions[index]!) };
          try {
            context.checkpoint();
            if (index === 0 && item.command.afterPrevious) this.requirePrevious(item.command.commandId);
            const stepPage = index === 0 && !item.command.afterPrevious ? item.page : this.executor.bindPage(item.page.pageId);
            postcondition = await this.executor.act(context, stepPage, this.wholeWait(actions, index), item.host);
            context.checkpoint();
            steps.push({ index, dispatch: context.since(mark), postcondition, ...this.executor.takeStepFacts?.() });
          if (postcondition.state !== "met" && postcondition.state !== "not_requested") { stoppedAt = index; break; }
        } catch (error) {
          failure = context.cancellation ?? engineErrorCode(error);
          // Every failed step says why: the failure site's own detail, or what the code means.
          const own = error instanceof EngineError && error.detail && failure === error.code ? error.detail : undefined;
          failureDetail = failure === "target_covered" && own ? `Covered by ${own}; dismiss or close it first.` : own ?? engineErrorDetail(failure);
          const seen = this.executor.takeStepFacts?.()?.seen;
          steps.push({ index, dispatch: context.since(mark), postcondition: { state: "unknown", kind: postconditionKind(actions[index]!) }, errorCode: failure, ...(seen ? { seen } : {}),
            ...(failure === "target_covered" && own ? { coveredBy: own } : {}), detail: failureDetail });
          break;
        }
      }
      actionPhaseFinished = !context.cancellation;
      // A point the page no longer has needs a new picture before anything else can be done, so the refusal brings one.
      const failed = failure === "stale_target" ? actions[steps.length - 1] : undefined;
      const pointLost = failed?.kind === "click_at" || failed?.kind === "move";
      // After its page closed, the session is on another.
      const here = !failure && actions.at(-1)?.kind === "close_page" ? undefined : item.page.pageId;
      if (!context.cancellation && (item.command.observe === "screenshot" || (item.picture || pointLost) && this.executor.screenshotAfterAction) && failure !== "previous_failed") {
        try {
          if (!this.executor.screenshotAfterAction) throw new EngineError("unsupported_capability");
          observation = await this.executor.screenshotAfterAction(context, this.executor.bindPage(here), item.command.view);
        } catch (error) { observation = { state: "unavailable", errorCode: engineErrorCode(error), ...(error instanceof EngineError && error.detail ? { detail: error.detail } : {}) }; }
      }
      else if (!context.cancellation && (item.command.observe === "local" || item.command.observe === "document") && failure !== "previous_failed") {
        try {
          const page = this.executor.bindPage(here);
          // Bound the final receipt envelope, not an unrelated fixed node allowance.
          // Longest terminal variants reserve room if the optional read times out.
          const budget = receiptObservationBudget(item.command.maxBytes,{sessionId:this.sessionId,commandId:item.command.commandId,state:"finished",reason:"timed_out",dispatch:"acknowledged",postcondition:{state:"unknown",kind:"navigation"},nextCommandId:Number.MAX_SAFE_INTEGER,page:item.page,steps,errorCode:"unsupported_capability",detail:failureDetail??LONGEST_LATE_DETAIL,stoppedAt:steps.length});
          observation = item.command.observe === "document" ? await this.documentAfterAction(context, page, budget, item.command.view?.scope) : this.executor.observeAfterAction ? await this.executor.observeAfterAction(context, page, budget) : await this.executor.observe(context, page, budget);
        }
        catch (error) { observation = { state: "unavailable", errorCode: engineErrorCode(error), ...(item.command.observe === "document" && error instanceof EngineError && error.detail ? { detail: error.detail } : {}) }; }
      }
    })().catch(error => { failure = engineErrorCode(error); });
    const restarted = await this.reconcile(execution, context, () => { item.record.state = { commandId: item.record.id, state: "reconciling", dispatch: context.dispatch }; }, item.page);
    if (restarted) observation = { state: "unavailable", errorCode: "timed_out" };
    // A timed-out optional read cannot rewrite already-known input effects.
    // Its own unavailable observation carries that timeout/cancellation.
    failure = actionPhaseFinished ? failure : context.cancellation ?? failure;
    if (failure === "cleanup_uncertain") { this.admission = "quarantined"; this.cancelQueued(); void this.stop().catch(() => undefined); }
    // A failure that was not a step's (a cancellation or timeout after the actions) says what its code means.
    if (failure && (!failureDetail || steps.at(-1)?.errorCode !== failure)) failureDetail = engineErrorDetail(failure);
    const reason = failure === "cancelled" || failure === "timed_out" ? failure : failure ? (context.dispatch === "not_started" ? "rejected" : "failed") : "completed";
    item.record.complete({ sessionId: this.sessionId, commandId: item.record.id, state: "finished", reason,
      dispatch: context.dispatch, postcondition, nextCommandId: this.store.nextId, page: item.page,
      steps: [...steps], ...(failure ? { errorCode: failure, detail: failureDetail!, stoppedAt: steps.length ? steps.length - 1 : 0 } : stoppedAt === undefined ? {} : { stoppedAt }), observation,
      ...(restarted ? { pageRestarted: restarted } : {}) });
    context.dispose();
    if (item.host) item.host.values.length = 0;
    this.bytes -= item.bytes;
    this.active = undefined;
    this.pump();
  }
  /** The text an action asked for, of the page it led to, as browser.document.read gives it. */
  private async documentAfterAction(context: CommandContext, page: EnginePageStamp, budget: EngineObservationBudget, scope?: EngineTarget): Promise<EngineObservation> {
    if (!this.executor.readDocument) throw new EngineError("unsupported_capability");
    const ready = this.executor.readyPage ? await this.executor.readyPage(context, page) : { page };
    return "observation" in ready ? ready.observation : this.executor.readDocument(context, ready.page, budget, undefined, scope);
  }
  private async runRead(item: ReadItem): Promise<void> {
    let observation: EngineObservation = { state: "unavailable", errorCode: "read_failed" };
    try { item.beforeRead?.(); }
    catch (error) { item.complete({ state: "unavailable", errorCode: engineErrorCode(error) }); item.context.dispose(); this.active = undefined; this.pump(); return; }
    const readBudget=readObservationBudget(item.maxBytes);
    const budget:EngineObservationBudget=item.mode!=="records"?readBudget:{maxBytes:item.maxBytes,fits:value=>{
      if(value.state!=="available"&&value.state!=="incomplete")return readBudget.fits(value);
      const records=value.records??value.nodes.map(node=>({...node,recordId:node.recordId??node.ref,kind:"control" as const}));
      return readBudget.fits({...value,nodes:[],records,...(item.previousSnapshotId===undefined?{}:{delta:{baseSnapshotId:item.previousSnapshotId,reset:true,resetReason:'baseline_unavailable',added:[],removed:[],changed:[]}})});
    }};
    const execution = Promise.resolve().then(async () => {
      // A read during a document navigation waits for the new document, or reports it pending.
      // A watch's read never brings its page to the front (the agent may be working on another) and reports a
      // navigation itself, as a new document generation.
      const ready = item.mode !== "screenshot" && item.mode !== "text" && this.executor.readyPage ? await this.executor.readyPage(item.context, item.page) : { page: item.page };
      if ("observation" in ready) return ready.observation;
      const page = ready.page;
      if (item.mode === "text") return this.executor.readText!(item.context, page, item.scope);
      return item.mode === "document" && this.executor.readDocument
      ? this.executor.readDocument(item.context, page, budget, item.cursor, item.scope)
      : item.mode === "screenshot" && this.executor.screenshot
        ? this.executor.screenshot(item.context, page, budget, item.options)
      : item.mode === "focus" ? (this.executor.readFocus ? this.executor.readFocus(item.context, page, budget) : Promise.reject(new EngineError("unsupported_capability")))
      : item.mode === "geometry" ? (this.executor.readGeometry ? this.executor.readGeometry(item.context, page, budget, item.scope) : Promise.reject(new EngineError("unsupported_capability")))
      : item.mode === 'records' && this.executor.readRecords ? this.executor.readRecords(item.context,page,budget,item.recordShape??'controls',item.scope,item.query)
      : this.executor.observe(item.context, page, budget, item.mode === "records", item.scope, item.query);
    }).then(value => { observation = item.mode === "records" ? this.records(value, item.page, item.maxBytes, item.previousSnapshotId, item.scope,item.recordShape) : value; }).catch(error => {
      observation = { state: "unavailable", errorCode: engineErrorCode(error), ...(error instanceof EngineError && error.detail && error.code !== "target_covered" ? { detail: error.detail } : {}) };
    });
    await this.reconcile(execution, item.context, () => undefined, item.page);
    item.complete(item.context.cancellation ? { state: "unavailable", errorCode: item.context.cancellation } : observation);
    item.context.dispose(); this.active = undefined; this.pump();
  }
  private records(observation: EngineObservation, page: EnginePageStamp, maxBytes: number, previousSnapshotId?: string, scope?: EngineTarget,shape:EngineRecordShape='controls'): EngineObservation {
    if (observation.state !== "available" && observation.state !== "incomplete") return observation;
    const records = observation.records??observation.nodes.map((node): EngineObservationRecord => ({ ...node, recordId: node.recordId ?? node.ref, kind: "control" }));
    const scopeKey=JSON.stringify({scope:scope??null,shape});
    const snapshotId = observation.snapshotId;
    const previous=previousSnapshotId===undefined?undefined:this.recordSnapshots.get(previousSnapshotId);
    if (snapshotId) {
      this.recordSnapshots.set(snapshotId, { page, scope: scopeKey, records, complete: observation.state === "available" });
      while (this.recordSnapshots.size > 2) this.recordSnapshots.delete(this.recordSnapshots.keys().next().value!);
    }
    let delta:EngineObservationDelta|undefined;
    if (previousSnapshotId !== undefined) {
      if (!previous || previous.scope !== scopeKey || previous.page.pageId !== page.pageId || previous.page.documentGeneration !== page.documentGeneration
        || !previous.complete || observation.state !== "available") {
        const resetReason=!previous?'baseline_unavailable':previous.scope!==scopeKey?'incompatible_scope':previous.page.pageId!==page.pageId||previous.page.documentGeneration!==page.documentGeneration?'document_changed':'incomplete_view';
        delta = { baseSnapshotId: previousSnapshotId, reset: true, resetReason, added: [], removed: [], changed: [] };
      } else {
      const oldById = new Map(previous.records.map(record => [record.recordId, record]));
      const newById = new Map(records.map(record => [record.recordId, record]));
      const content = (record: EngineObservationRecord) => JSON.stringify(record,(key,value)=>key==='ref'?undefined:value);
      const unchanged=records.filter(record=>oldById.has(record.recordId)&&content(oldById.get(record.recordId)!)===content(record));
      delta = { baseSnapshotId: previousSnapshotId, reset:false,
        added: records.filter(record => !oldById.has(record.recordId)),
        removed: previous.records.filter(record => !newById.has(record.recordId)).map(record => record.recordId),
        changed: records.filter(record => oldById.has(record.recordId) && content(oldById.get(record.recordId)!) !== content(record)),
        refs:unchanged.flatMap(record=>[{recordId:record.recordId,ref:record.ref},...(record.kind==='form'?record.fields.map(field=>({recordId:field.recordId!,ref:field.ref})):[])]),
        order:records.map(record=>record.recordId) };
      }
    }
    const projected: EngineObservation = { ...observation, nodes: [], records:delta?.reset===false?[]:records, ...(delta ? { delta } : {}) };
    const budget=readObservationBudget(maxBytes);
    const reset: EngineObservation = { ...observation, nodes: [], records, ...(previousSnapshotId === undefined ? {} : { delta: { baseSnapshotId: previousSnapshotId, reset: true, resetReason:'full_more_compact', added: [], removed: [], changed: [] } }) };
    const bytes=(value:EngineObservation)=>Buffer.byteLength(JSON.stringify(encodeEngineResult({observation:value,nextCommandId:Number.MAX_SAFE_INTEGER})));
    if (budget.fits(projected)&&(delta?.reset!==false||bytes(projected)<bytes(reset))) return projected;
    return budget.fits(reset) ? reset : { state: "unavailable", errorCode: "output_budget" };
  }
  /** Waits for the operation after its deadline. A page that never answers is replaced when possible; otherwise the session is quarantined. */
  private async reconcile(execution: Promise<void>, context: CommandContext, onReconciling: () => void, page?: EnginePageStamp): Promise<{ pageId: string; url?: string } | undefined> {
    let settled = false;
    const finished = execution.finally(() => { settled = true; });
    await Promise.race([finished, context.aborted]);
    if (settled) return undefined;
    onReconciling();
    let dispose!: () => void;
    await Promise.race([finished, new Promise<void>(resolve => { dispose = this.clock.schedule(resolve, this.reconciliationMs); })]);
    dispose();
    if (settled) return undefined;
    const restarted = page && this.executor.recover ? await this.recoverPage(page) : undefined;
    // The hung call belongs to the closed page; the lane continues on the new one.
    if (restarted) return restarted;
    this.admission = "quarantined"; this.cancelQueued(); void this.stop().catch(() => undefined);
    return undefined;
  }
  private async recoverPage(page: EnginePageStamp): Promise<{ pageId: string; url?: string } | undefined> {
    let dispose!: () => void;
    const deadline = new Promise<undefined>(resolve => { dispose = this.clock.schedule(() => resolve(undefined), SessionEngine.RECOVERY_MS); });
    try { return await Promise.race([this.executor.recover!(page).catch(() => undefined), deadline]); }
    finally { dispose(); }
  }
  static RECOVERY_MS = 15_000;
  private cancelled(item: QueueItem): EngineReceipt {
    return { sessionId: this.sessionId, commandId: item.record.id, state: "finished", reason: "cancelled",
      dispatch: "not_started", postcondition: { state: "not_requested" }, nextCommandId: this.store.nextId,
      page: item.page, steps: [], errorCode: "cancelled", observation: { state: "none" } };
  }
  /** The operator takes the page: queued model actions are cancelled and an in-flight one finishes first. Reads continue. */
  async pause(reason: string): Promise<void> {
    if (this.admission !== "open") throw new EngineError("session_closed");
    this.operator = reason.slice(0, 80);
    for (let index = this.queue.length - 1; index >= 0; index--) {
      const item = this.queue[index]!;
      if (item.kind !== "command") continue;
      this.queue.splice(index, 1); this.bytes -= item.bytes; item.context.cancel(); item.context.dispose();
      item.record.complete({ ...this.cancelled(item), reason: "cancelled", errorCode: "operator_control" });
    }
    const active = this.active?.item;
    if (active?.kind === "command") await active.record.result.catch(() => undefined);
  }
  resume(): void { this.operator = undefined; }
  get operatorControl(): string | undefined { return this.operator; }
  private cancelQueued(): void {
    for (const item of this.queue.splice(0)) {
      this.bytes -= item.bytes; item.context.cancel(); item.context.dispose();
      if (item.kind === "command") { item.record.complete(this.cancelled(item)); if (item.host) item.host.values.length = 0; }
      else item.complete({ state: "unavailable", errorCode: "cancelled" });
    }
  }
}
