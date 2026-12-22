import { EngineError, engineErrorCode, type EngineObservation, type EnginePageStamp, type EngineTarget } from "@newton-browser/core";
import type { EngineClock } from "./command-context.ts";

// browser.watch: an agent waiting on part of a page (a support chat's reply, a job's status) gets the change the
// moment it shows, instead of sleeping and reading again. A watch keeps the text it last reported; each read compares
// the scope's current text with it, so a change made while nobody was waiting is still reported by the next wait.
// Reads go through the session's lane like any read, a short one at a time, so the agent's own commands interleave.
// They run when the page signals a change (DOM, frame, navigation and dialog events) and at least every second, which
// also covers what sends no event: closed shadow roots and cross-site frames. Nothing is added to the page.

/** What counts as a change: `text` appearing (once more than before), `gone` disappearing, or only `added` lines. */
export type EngineWatchUntil = Readonly<{ text: string } | { gone: string } | { added: true }>;
export type EngineWatchEnd = "navigated" | "page_closed" | "scope_gone" | "timed_out" | "stopped" | "session_stopped";
export type EngineWatchResult =
  | Readonly<{ watchId: string; state: "changed"; trust: "untrusted_page_content"; added: readonly string[]; removed: readonly string[];
      addedLines: number; removedLines: number; truncated?: true; scopeHidden?: true; incomplete?: true }>
  | Readonly<{ watchId: string; state: "unchanged" }>
  | Readonly<{ watchId: string; state: "ended"; reason: EngineWatchEnd }>;
export type EngineWatchStart = Readonly<{ watchId: string; page: EnginePageStamp; endsInMs: number; lines: number; tail: string;
  trust: "untrusted_page_content"; scopeHidden?: true; incomplete?: true }>;

export interface WatchReader {
  /** The scope's current text, read in the session's lane. */
  read(pageId: string, scope: EngineTarget | undefined): Promise<EngineObservation>;
  bindPage(pageId?: string): EnginePageStamp;
  onChange?(listener: () => void): () => void;
}

export const WATCH_LIMITS = Object.freeze({
  activePerSession: 8, defaultEndAfterMs: 3_600_000, minEndAfterMs: 10_000, maxEndAfterMs: 14_400_000,
  defaultWaitMs: 60_000, maxWaitMs: 120_000,
  /** Read at least this often, and no more often than readGapMs however many events the page sends. */
  pollMs: 1_000, readGapMs: 400,
  /** A change is reported once two reads this far apart agree (a reply still streaming in), or after settleMaxMs. */
  settleMs: 700, settleMaxMs: 5_000,
  /** The scope must be missing this many reads in a row before the watch ends: a re-render briefly removes it. */
  missingReads: 3,
  addedChars: 6_000, removedChars: 1_500, lineChars: 500, tailChars: 1_500,
});

const TRANSIENT_READS = new Set<string>(["stale_target", "search_incomplete", "read_failed"]);

type Watch = {
  id: string; pageId: string; generation: number; scope: EngineTarget | undefined; until: EngineWatchUntil | undefined;
  reported: string; endsAt: number; ended: EngineWatchEnd | undefined; missing: number;
  pending: Promise<EngineWatchResult> | undefined; stopped: Promise<void>; stop: () => void;
};

export class SessionWatches {
  private readonly reader: WatchReader;
  private readonly clock: EngineClock;
  private readonly watches = new Map<string, Watch>();
  private nextId = 1;
  constructor(reader: WatchReader, clock: EngineClock) { this.reader = reader; this.clock = clock; }

  async start(options: { pageId?: string; scope?: EngineTarget; until?: EngineWatchUntil; endAfterMs?: number }): Promise<EngineWatchStart> {
    if ([...this.watches.values()].filter(watch => !watch.ended).length >= WATCH_LIMITS.activePerSession) throw new EngineError("work_limit");
    const page = this.reader.bindPage(options.pageId);
    const endAfterMs = options.endAfterMs ?? WATCH_LIMITS.defaultEndAfterMs;
    let baseline = await this.reader.read(page.pageId, options.scope);
    // A scope the page re-renders as it is read (a ticking clock, a chat drawing a reply) can come back stale or
    // half-read once; read it again before refusing the watch.
    for (let attempt = 1; attempt <= 3 && baseline.state === "unavailable" && TRANSIENT_READS.has(baseline.errorCode); attempt++) {
      await new Promise<void>(resolve => { this.clock.schedule(resolve, 150 * attempt); });
      baseline = await this.reader.read(page.pageId, options.scope);
    }
    if (baseline.state !== "available" && baseline.state !== "incomplete") throw new EngineError(baseline.state === "unavailable" ? baseline.errorCode : "read_failed");
    const text = baseline.text ?? "";
    let stop!: () => void;
    const stopped = new Promise<void>(resolve => { stop = resolve; });
    const watch: Watch = { id: `w${this.nextId++}`, pageId: page.pageId, generation: (baseline.page ?? page).documentGeneration, scope: options.scope,
      until: options.until, reported: text, endsAt: this.clock.now() + endAfterMs, ended: undefined, missing: 0, pending: undefined, stopped, stop };
    this.watches.set(watch.id, watch);
    // Ended watches stay readable for a while; the oldest go first.
    for (const [id, old] of this.watches) if (this.watches.size > 16 && old.ended) this.watches.delete(id);
    const lines = textLines(text);
    return { watchId: watch.id, page: baseline.page ?? page, endsInMs: endAfterMs, lines: lines.length, tail: tail(text, WATCH_LIMITS.tailChars), trust: "untrusted_page_content",
      ...(baseline.scopeHidden ? { scopeHidden: true as const } : {}), ...(baseline.complete === false ? { incomplete: true as const } : {}) };
  }

  /** Return the next change, at once when one is already there; `unchanged` when timeoutMs passes first. */
  wait(watchId: string, timeoutMs: number): Promise<EngineWatchResult> {
    const watch = this.watch(watchId);
    if (watch.ended) return Promise.resolve({ watchId, state: "ended", reason: watch.ended });
    // A second wait joins the one already running: both are told the same change.
    if (watch.pending) return watch.pending;
    const pending = this.next(watch, this.clock.now() + timeoutMs).finally(() => { if (watch.pending === pending) watch.pending = undefined; });
    watch.pending = pending;
    return pending;
  }

  stop(watchId: string): EngineWatchResult {
    const watch = this.watch(watchId);
    this.end(watch, "stopped");
    return { watchId, state: "ended", reason: watch.ended! };
  }

  get open(): boolean { return [...this.watches.values()].some(watch => !watch.ended); }
  endAll(reason: EngineWatchEnd): void { for (const watch of this.watches.values()) this.end(watch, reason); }

  private watch(watchId: string): Watch {
    const watch = typeof watchId === "string" ? this.watches.get(watchId) : undefined;
    if (!watch) throw new EngineError("unknown_watch");
    return watch;
  }

  private end(watch: Watch, reason: EngineWatchEnd): void {
    if (watch.ended) return;
    watch.ended = reason; watch.stop();
  }

  private async next(watch: Watch, deadline: number): Promise<EngineWatchResult> {
    for (;;) {
      if (watch.ended) return { watchId: watch.id, state: "ended", reason: watch.ended };
      const sample = await this.sample(watch);
      if (watch.ended) return { watchId: watch.id, state: "ended", reason: watch.ended };
      if (sample) {
        let candidate = sample;
        if (qualifies(watch, candidate.text)) {
          // Let a reply that is still arriving finish before reporting it.
          for (const settleEnd = this.clock.now() + WATCH_LIMITS.settleMaxMs; this.clock.now() < settleEnd;) {
            await this.pause(watch, WATCH_LIMITS.settleMs, false);
            const again = await this.sample(watch);
            if (watch.ended) return { watchId: watch.id, state: "ended", reason: watch.ended };
            if (!again) continue;
            const settled = again.text === candidate.text;
            candidate = again;
            if (settled) break;
          }
          if (qualifies(watch, candidate.text)) {
            const change = lineChange(watch.reported, candidate.text);
            watch.reported = candidate.text;
            return { watchId: watch.id, state: "changed", trust: "untrusted_page_content", ...change,
              ...(candidate.scopeHidden ? { scopeHidden: true as const } : {}), ...(candidate.incomplete ? { incomplete: true as const } : {}) };
          }
        }
      }
      const now = this.clock.now();
      if (now >= watch.endsAt) { this.end(watch, "timed_out"); continue; }
      if (now >= deadline) return { watchId: watch.id, state: "unchanged" };
      await this.pause(watch, Math.min(deadline, watch.endsAt) - now, true);
    }
  }

  /** One read of the scope: its text, or undefined for a read that could not tell (the watch may have ended). */
  private async sample(watch: Watch): Promise<{ text: string; scopeHidden: boolean; incomplete: boolean } | undefined> {
    let page: EnginePageStamp;
    try { page = this.reader.bindPage(watch.pageId); }
    catch (error) { this.end(watch, endFor(engineErrorCode(error)) ?? "page_closed"); return undefined; }
    if (page.documentGeneration !== watch.generation) { this.end(watch, "navigated"); return undefined; }
    let observation: EngineObservation;
    try { observation = await this.reader.read(watch.pageId, watch.scope); }
    catch (error) { observation = { state: "unavailable", errorCode: engineErrorCode(error) }; }
    if (watch.ended) return undefined;
    if ((observation.state === "available" || observation.state === "incomplete") && typeof observation.text === "string") {
      if (observation.page && observation.page.pageId === watch.pageId && observation.page.documentGeneration !== watch.generation) { this.end(watch, "navigated"); return undefined; }
      watch.missing = 0;
      return { text: observation.text, scopeHidden: observation.scopeHidden === true, incomplete: observation.complete === false };
    }
    if (observation.state !== "unavailable") return undefined;
    const ended = endFor(observation.errorCode);
    if (ended) { this.end(watch, ended); return undefined; }
    if (["not_found", "stale_ref", "stale_target"].includes(observation.errorCode) && ++watch.missing >= WATCH_LIMITS.missingReads) this.end(watch, "scope_gone");
    // Anything else (frames still loading, a slow read) is asked again on the next read.
    return undefined;
  }

  /** Until the page signals a change (when `onChange`), ms pass, or the watch ends; never sooner than the read gap. */
  private async pause(watch: Watch, ms: number, onChange: boolean): Promise<void> {
    const wait = Math.max(0, Math.min(ms, onChange ? WATCH_LIMITS.pollMs : ms));
    let release!: () => void;
    const woken = new Promise<void>(resolve => { release = resolve; });
    const timers: (() => void)[] = [this.clock.schedule(release, wait)];
    let unsubscribe: (() => void) | undefined;
    if (onChange && this.reader.onChange) {
      // Events that our own read caused arrive during it; only those after the gap wake the watch.
      const armed = new Promise<void>(resolve => { timers.push(this.clock.schedule(resolve, Math.min(wait, WATCH_LIMITS.readGapMs))); });
      void armed.then(() => { if (!unsubscribe) unsubscribe = this.reader.onChange!(release); });
    }
    try { await Promise.race([woken, watch.stopped]); }
    finally { timers.forEach(cancel => cancel()); unsubscribe?.(); unsubscribe = () => undefined; }
  }
}

function endFor(code: string): EngineWatchEnd | undefined {
  return code === "unknown_page" ? "page_closed" : code === "session_closed" || code === "session_quarantined" || code === "cleanup_uncertain" ? "session_stopped" : undefined;
}

function qualifies(watch: Watch, text: string): boolean {
  if (text === watch.reported) return false;
  const until = watch.until;
  if (!until) return true;
  if ("added" in until) return lineChange(watch.reported, text).addedLines > 0;
  const needle = normalize("text" in until ? until.text : until.gone);
  const before = occurrences(normalize(watch.reported), needle), after = occurrences(normalize(text), needle);
  return "text" in until ? after > before : after < before;
}

const normalize = (text: string) => text.toLowerCase().replace(/\s+/gu, " ").trim();
function occurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  for (let index = haystack.indexOf(needle); index !== -1; index = haystack.indexOf(needle, index + needle.length)) count++;
  return count;
}

function textLines(text: string): string[] {
  return text.split("\n").map(line => line.replace(/\s+/gu, " ").trim()).filter(Boolean);
}

function tail(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(text.length - max);
  const newline = cut.indexOf("\n");
  return newline !== -1 && newline < max / 2 ? cut.slice(newline + 1) : cut;
}

/** Lines added and removed from `before` to `after`, in page order, bounded for the result. */
export function lineChange(before: string, after: string): { added: string[]; removed: string[]; addedLines: number; removedLines: number; truncated?: true } {
  const a = textLines(before), b = textLines(after);
  // Pages mostly change in one place (a chat grows at its end): drop the shared start and end first.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const midA = a.slice(start, endA), midB = b.slice(start, endB);
  let added: string[], removed: string[];
  if (midA.length * midB.length <= 4_000_000) {
    // Longest common subsequence over the changed middle.
    const width = midB.length + 1;
    const table = new Uint32Array((midA.length + 1) * width);
    for (let i = midA.length - 1; i >= 0; i--) for (let j = midB.length - 1; j >= 0; j--) {
      table[i * width + j] = midA[i] === midB[j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    }
    added = []; removed = [];
    let i = 0, j = 0;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) { i++; j++; }
      else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) removed.push(midA[i++]!);
      else added.push(midB[j++]!);
    }
    removed.push(...midA.slice(i)); added.push(...midB.slice(j));
  } else {
    const count = new Map<string, number>();
    for (const line of midA) count.set(line, (count.get(line) ?? 0) + 1);
    added = midB.filter(line => { const left = count.get(line) ?? 0; if (left > 0) { count.set(line, left - 1); return false; } return true; });
    const kept = new Map<string, number>();
    for (const line of midB) kept.set(line, (kept.get(line) ?? 0) + 1);
    removed = midA.filter(line => { const left = kept.get(line) ?? 0; if (left > 0) { kept.set(line, left - 1); return false; } return true; });
  }
  const boundedAdded = bound(added, WATCH_LIMITS.addedChars, true), boundedRemoved = bound(removed, WATCH_LIMITS.removedChars, false);
  return { added: boundedAdded.lines, removed: boundedRemoved.lines, addedLines: added.length, removedLines: removed.length,
    ...(boundedAdded.cut || boundedRemoved.cut ? { truncated: true as const } : {}) };
}

/** Keep lines within maxChars: the newest (last) added lines, the first removed ones. */
function bound(lines: string[], maxChars: number, keepLast: boolean): { lines: string[]; cut: boolean } {
  const shortened = lines.map(line => line.length > WATCH_LIMITS.lineChars ? `${line.slice(0, WATCH_LIMITS.lineChars)}…` : line);
  const ordered = keepLast ? [...shortened].reverse() : shortened;
  const kept: string[] = [];
  let used = 0;
  for (const line of ordered) { if (used + line.length > maxChars) break; kept.push(line); used += line.length; }
  return { lines: keepLast ? kept.reverse() : kept, cut: kept.length < lines.length || shortened.some((line, index) => line !== lines[index]) };
}
