import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NEWTON_BROWSER_VERSION } from "./package-metadata.ts";

/** One call's facts, for finding where time goes. Never an address, page text, a value, a selector or a picture. */
export type CallRecord = { at: string; version: string; client?: string; session?: string; tool: string; ms: number; outcome: string; error?: string;
  kinds?: string[]; point?: true; observe?: string; picture?: true; followed?: true; reopened?: true; hint?: true; normalized?: number;
  /** Asked for: pauses of a set length, how many and how long together, and the limits of all waits and pauses. */
  pauses?: number; pauseMs?: number; waitMs?: number;
  /** What happened: how long steps waited for their targets, and how many pauses ended before their time. */
  waitedMs?: number; endedEarly?: number; bytes: number };

const KEEP_DAYS = 60;
const TOKEN = /^[a-z0-9_.-]{1,60}$/iu;
const token = (value: unknown): string | undefined => typeof value === "string" && TOKEN.test(value) ? value : undefined;
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** Off unless the folder `calls` exists in Newton Browser's own folder (or NEWTON_BROWSER_CALL_LOG_DIR names one): make
 * it to turn the log on, delete it to turn it off and remove what it held. */
export function callLogDirectory(env: NodeJS.ProcessEnv, configured: string): string | undefined {
  const directory = env.NEWTON_BROWSER_CALL_LOG_DIR ?? path.join(configured, "calls");
  try { return path.isAbsolute(directory) && fs.lstatSync(directory).isDirectory() ? directory : undefined; } catch { return undefined; }
}

/** Appends one line per call to a day's file in `directory`, on this computer only, and drops files older than 60 days. */
export function openCallLog(directory: string): (record: CallRecord) => void {
  let ready: boolean | undefined;
  return record => {
    try {
      if (ready === undefined) {
        ready = false;
        const oldest = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
        for (const name of fs.readdirSync(directory)) if (/^\d{4}-\d{2}-\d{2}\.jsonl$/u.test(name) && name.slice(0, 10) < oldest) fs.rmSync(path.join(directory, name), { force: true });
        ready = true;
      }
      // One short append per call: several servers write the same day's file.
      if (ready) fs.appendFile(path.join(directory, `${record.at.slice(0, 10)}.jsonl`), `${JSON.stringify(record)}\n`, { mode: 0o600 }, () => undefined);
    } catch { /* A log that cannot be written never costs a call. */ }
  };
}

export function callRecord(input: { tool: unknown; args: unknown; response: unknown; ms: number; client?: string | undefined }): CallRecord {
  const args = object(input.args), command = object(args.command), action = object(command.action);
  const steps = Array.isArray(action.steps) ? action.steps.map(object) : [action];
  const kinds = steps.map(step => token(step.kind)).filter(kind => kind !== undefined).slice(0, 32);
  const waits = steps.flatMap(step => [step.ms, step.timeoutMs]).filter(value => typeof value === "number").reduce((sum, value) => sum + value, 0);
  const pauses = steps.flatMap(step => [step, object(step.waitFor)]).filter(wait => typeof wait.ms === "number" && ["text", "url", "title", "target", "state"].every(key => wait[key] === undefined)).map(wait => wait.ms as number);
  const result = object(object(input.response).result), content = Array.isArray(result.content) ? result.content.map(object) : [];
  const text = content.find(part => part.type === "text")?.text;
  let output: Record<string, unknown> = {};
  try { output = object(typeof text === "string" ? JSON.parse(text) : undefined); } catch { /* not a JSON result */ }
  const told = Array.isArray(output.steps) ? output.steps.map(object) : [], waited = told.reduce((sum, step) => sum + (typeof step.waitedMs === "number" ? step.waitedMs : 0), 0), early = told.filter(step => step.endedEarly !== undefined).length;
  const failed = told.filter(step => step.errorCode !== undefined).at(-1);
  const error = token(output.errorCode) ?? token(failed?.errorCode) ?? token(object(output.observation).errorCode);
  const session = typeof args.sessionId === "string" ? args.sessionId : typeof output.sessionId === "string" ? output.sessionId : undefined;
  const client = token(input.client), observe = token(command.observe) ?? token(object(command.observe).kind);
  return { at: new Date().toISOString(), version: NEWTON_BROWSER_VERSION, ...(client ? { client } : {}),
    ...(session ? { session: createHash("sha256").update(session).digest("hex").slice(0, 12) } : {}),
    tool: token(input.tool) ?? "unknown", ms: Math.round(input.ms),
    outcome: token(output.reason) ?? (input.response === null ? "cancelled" : result.isError === true || object(input.response).error ? "refused" : "ok"),
    ...(error ? { error } : {}), ...(kinds.length ? { kinds } : {}),
    ...(steps.some(step => step.captureId !== undefined || object(step.at).captureId !== undefined) ? { point: true as const } : {}),
    ...(observe ? { observe } : {}), ...(content.some(part => part.type === "image") ? { picture: true as const } : {}),
    ...(typeof text === "string" && text.includes("\"followed\":true") ? { followed: true as const } : {}), ...(error === "page_reopened" ? { reopened: true as const } : {}),
    ...(output.hint === undefined ? {} : { hint: true as const }), ...(Array.isArray(output.normalized) ? { normalized: output.normalized.length } : {}),
    ...(pauses.length ? { pauses: pauses.length, pauseMs: pauses.reduce((sum, ms) => sum + ms, 0) } : {}), ...(waits ? { waitMs: waits } : {}),
    ...(waited ? { waitedMs: waited } : {}), ...(early ? { endedEarly: early } : {}), bytes: typeof text === "string" ? Buffer.byteLength(text) : 0 };
}
