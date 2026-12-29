import type { Readable, Writable } from "node:stream";

import { EngineError } from "@newton-browser/core";

export const DEFAULT_CDP_MAX_MESSAGE_BYTES = 4 * 1024 * 1024;
export const DEFAULT_CDP_MAX_PENDING_REQUESTS = 256;
const MAX_WAITING_REQUESTS = 4_096;
// Modern production pages can emit several hundred Network/Target events while
// one request-stage Fetch acknowledgement is in flight. Keep the queue bounded
// at the existing audited hard ceiling without making ordinary commerce/media
// navigation terminally tear down the private transport.
export const DEFAULT_CDP_MAX_EVENT_QUEUE = 1024;
export const DEFAULT_CDP_MAX_LISTENERS = 16;
const oversizedReadMethods = new Set([
  'Accessibility.getFullAXTree', 'Accessibility.getPartialAXTree',
  'Accessibility.getChildAXNodes', 'Accessibility.queryAXTree',
  'Accessibility.getAXNodeAndAncestors',
  'DOM.getDocument', 'DOM.describeNode', 'Page.captureScreenshot',
]);

export type CdpParams = Record<string, unknown>;
export type CdpEvent = Readonly<{
  method: string;
  params: CdpParams;
  sessionId: string | null;
}>;

export type CdpEventListener = (event: CdpEvent) => void | Promise<void>;

export type CdpTransportErrorCode =
  | "cdp_transport_closed"
  | "cdp_incomplete_frame"
  | "cdp_invalid_frame"
  | "cdp_message_too_large"
  | "cdp_pending_limit"
  | "cdp_event_queue_overflow"
  | "cdp_event_listener_limit"
  | "cdp_backpressure_limit"
  | "cdp_write_failed"
  | "cdp_protocol_error";

const ERROR_MESSAGES: Record<CdpTransportErrorCode, string> = {
  cdp_transport_closed: "CDP transport closed.",
  cdp_incomplete_frame: "CDP transport ended with an incomplete frame.",
  cdp_invalid_frame: "CDP transport received an invalid frame.",
  cdp_message_too_large: "CDP message exceeded the configured byte limit.",
  cdp_pending_limit: "CDP pending request limit reached.",
  cdp_event_queue_overflow: "CDP event queue limit reached.",
  cdp_event_listener_limit: "CDP event listener limit reached.",
  cdp_backpressure_limit: "CDP transport backpressure limit reached.",
  cdp_write_failed: "CDP transport write failed.",
  cdp_protocol_error: "CDP command failed.",
};

export class CdpTransportError extends Error {
  readonly code: CdpTransportErrorCode;
  readonly detail?: string;

  constructor(code: CdpTransportErrorCode, detail?: string) {
    super(detail ? `${ERROR_MESSAGES[code]}: ${detail}` : ERROR_MESSAGES[code]);
    this.name = "CdpTransportError";
    this.code = code;
    if (detail) this.detail = detail;
  }
}

type PendingRequest = Readonly<{
  method: string;
  sessionId: string | null;
  resolve: (value: CdpParams) => void;
  reject: (error: Error) => void;
}>;
/** Chrome never answers a request to a session that ended: it fails at once instead of holding its caller to a deadline. */
const sessionLeft = (): Error => new EngineError("stale_target", undefined, "The frame or page left before it answered; look again before repeating an action.");

export type CdpTransportOptions = Readonly<{
  maxMessageBytes?: number;
  maxPendingRequests?: number;
  maxEventQueue?: number;
  maxListeners?: number;
}>;

export interface PrivateCdpTransport {
  readonly closed: boolean;
  readonly pendingRequestCount: number;
  send(method: string, params?: CdpParams, sessionId?: string | null): Promise<CdpParams>;
  onEvent(listener: CdpEventListener): () => void;
  close(): void;
}

export class CdpPipeTransport implements PrivateCdpTransport {
  private readonly readable: Readable;
  private readonly writable: Writable;
  private readonly maxMessageBytes: number;
  private readonly maxPendingRequests: number;
  private readonly maxEventQueue: number;
  private readonly maxListeners: number;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly waiting: (PendingRequest & { params: CdpParams })[] = [];
  /** Ended sessions, and the requests that ended with them, whose late reply is not an unknown one. The newest are kept. */
  private readonly endedSessions = new Set<string>();
  private readonly endedRequests = new Set<number>();
  private readonly listeners = new Set<CdpEventListener>();
  private readonly eventQueue: CdpEvent[] = [];
  private eventProcessing = false;
  private nextId = 1;
  private buffer: Buffer = Buffer.alloc(0);
  private discardingOversizedRead = false;
  private writeTail: Promise<void> = Promise.resolve();
  private terminalError: CdpTransportError | null = null;

  private readonly handleData = (chunk: Buffer | string): void => {
    this.consume(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  };
  private readonly handleEnd = (): void => {
    this.fail(this.buffer.length > 0 || this.discardingOversizedRead ? "cdp_incomplete_frame" : "cdp_transport_closed");
  };
  private readonly handleError = (): void => {
    this.fail("cdp_transport_closed");
  };
  private readonly handleClose = (): void => {
    this.fail(this.buffer.length > 0 || this.discardingOversizedRead ? "cdp_incomplete_frame" : "cdp_transport_closed");
  };

  constructor(readable: Readable, writable: Writable, options: CdpTransportOptions = {}) {
    this.readable = readable;
    this.writable = writable;
    this.maxMessageBytes = boundedInteger(options.maxMessageBytes, DEFAULT_CDP_MAX_MESSAGE_BYTES, 16 * 1024 * 1024);
    this.maxPendingRequests = boundedInteger(options.maxPendingRequests, DEFAULT_CDP_MAX_PENDING_REQUESTS, 1024);
    this.maxEventQueue = boundedInteger(options.maxEventQueue, DEFAULT_CDP_MAX_EVENT_QUEUE, 1024);
    this.maxListeners = boundedInteger(options.maxListeners, DEFAULT_CDP_MAX_LISTENERS, 64);
    readable.on("data", this.handleData);
    readable.once("end", this.handleEnd);
    readable.on("error", this.handleError);
    readable.once("close", this.handleClose);
    writable.on("error", this.handleError);
    writable.once("close", this.handleClose);
  }

  get closed(): boolean {
    return this.terminalError !== null;
  }

  get pendingRequestCount(): number {
    return this.pending.size;
  }

  send(method: string, params: CdpParams = {}, sessionId: string | null = null): Promise<CdpParams> {
    if (this.terminalError) return Promise.reject(this.terminalError);
    if (!validMethod(method) || !plainRecord(params) || (sessionId !== null && !validSessionId(sessionId))) {
      return Promise.reject(new CdpTransportError("cdp_invalid_frame"));
    }
    if (sessionId !== null && this.endedSessions.has(sessionId)) return Promise.reject(sessionLeft());
    // Over the limit a page's request waits its turn: refusing it failed whatever was asked while many were open. What
    // is asked of the browser itself never waits, so a page that answers nothing can still be closed.
    if (sessionId !== null && (this.waiting.length > 0 || this.pending.size >= this.maxPendingRequests)) {
      if (this.waiting.length >= MAX_WAITING_REQUESTS) return Promise.reject(new CdpTransportError("cdp_pending_limit"));
      return new Promise<CdpParams>((resolve, reject) => { this.waiting.push({ method, params, sessionId, resolve, reject }); });
    }
    return this.issue(method, params, sessionId);
  }

  /** Sends what waited, in order, as far as the limit allows. */
  private issueWaiting(): void {
    while (!this.terminalError && this.waiting.length > 0 && this.pending.size < this.maxPendingRequests) {
      const { method, params, sessionId, resolve, reject } = this.waiting.shift()!;
      this.issue(method, params, sessionId).then(resolve, reject);
    }
  }

  private issue(method: string, params: CdpParams, sessionId: string | null): Promise<CdpParams> {
    const id = this.allocateId();
    const message: CdpParams = { id, method, params };
    if (sessionId) message.sessionId = sessionId;
    let payload: Buffer;
    try {
      payload = Buffer.from(`${JSON.stringify(message)}\0`, "utf8");
    } catch {
      return Promise.reject(new CdpTransportError("cdp_invalid_frame"));
    }
    if (payload.length - 1 > this.maxMessageBytes) {
      return Promise.reject(new CdpTransportError("cdp_message_too_large"));
    }

    const result = new Promise<CdpParams>((resolve, reject) => {
      this.pending.set(id, { method, sessionId, resolve, reject });
    });
    const write = this.writeTail.then(() => this.writePayload(payload));
    this.writeTail = write.catch(() => {});
    void write.catch(() => this.fail("cdp_write_failed"));
    return result;
  }

  onEvent(listener: CdpEventListener): () => void {
    if (this.terminalError) return () => {};
    if (this.listeners.has(listener)) return () => this.listeners.delete(listener);
    if (this.listeners.size >= this.maxListeners) {
      this.fail("cdp_event_listener_limit");
      return () => {};
    }
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.fail("cdp_transport_closed");
    if (typeof this.writable.destroy === "function") this.writable.destroy();
    if (typeof this.readable.destroy === "function") this.readable.destroy();
  }

  private consume(chunk: Buffer): void {
    if (this.terminalError || chunk.length === 0) return;
    let offset = 0;
    while (!this.terminalError && offset < chunk.length) {
      const delimiter = chunk.indexOf(0, offset);
      const end = delimiter < 0 ? chunk.length : delimiter;
      const segment = chunk.subarray(offset, end);
      if (this.discardingOversizedRead) {
        if (delimiter < 0) return;
        this.discardingOversizedRead = false;
        offset = delimiter + 1;
        continue;
      }
      if (this.buffer.length + segment.length > this.maxMessageBytes) {
        // A bounded observation failure must not destroy unrelated commands or
        // the session. Recover only a positively correlated, read-only response.
        // Chromium serializes its response id first. If that prefix is absent
        // or ambiguous, retain the existing terminal behavior (including events).
        const prefix = Buffer.concat([this.buffer.subarray(0,128),segment.subarray(0,128)]).subarray(0,128).toString('ascii');
        const match = /^\s*\{\s*"id"\s*:\s*([1-9][0-9]*)\s*,/u.exec(prefix);
        const id = match ? Number(match[1]) : 0;
        const pending = Number.isSafeInteger(id) ? this.pending.get(id) : undefined;
        if (pending && oversizedReadMethods.has(pending.method)) {
          this.pending.delete(id); this.buffer = Buffer.alloc(0);
          this.issueWaiting();
          pending.reject(new CdpTransportError('cdp_message_too_large'));
          this.discardingOversizedRead = delimiter < 0;
          if (delimiter < 0) return;
          offset = delimiter + 1;
          continue;
        }
        this.fail("cdp_message_too_large");
        return;
      }
      if (segment.length > 0) {
        this.buffer = this.buffer.length === 0 ? segment : Buffer.concat([this.buffer, segment]);
      }
      if (delimiter < 0) return;
      const frame = this.buffer;
      this.buffer = Buffer.alloc(0);
      if (frame.length > 0) this.handleFrame(frame);
      offset = delimiter + 1;
    }
  }

  private handleFrame(frame: Buffer): void {
    let value: unknown;
    try {
      value = JSON.parse(frame.toString("utf8"));
    } catch {
      this.fail("cdp_invalid_frame");
      return;
    }
    if (!plainRecord(value)) {
      this.fail("cdp_invalid_frame");
      return;
    }

    if (Number.isSafeInteger(value.id) && Number(value.id) > 0) {
      const pending = this.pending.get(Number(value.id));
      if (!pending) {
        if (this.endedRequests.delete(Number(value.id))) return;
        this.fail("cdp_invalid_frame");
        return;
      }
      this.pending.delete(Number(value.id));
      this.issueWaiting();
      if (plainRecord(value.error)) {
        const detail = typeof value.error.message === "string" ? value.error.message.slice(0, 240) : undefined;
        pending.reject(new CdpTransportError("cdp_protocol_error", detail));
      }
      else pending.resolve(plainRecord(value.result) ? value.result : {});
      return;
    }

    if (typeof value.method !== "string" || !validMethod(value.method)) {
      this.fail("cdp_invalid_frame");
      return;
    }
    if (value.sessionId !== undefined && (typeof value.sessionId !== "string" || !validSessionId(value.sessionId))) {
      this.fail("cdp_invalid_frame");
      return;
    }
    const event: CdpEvent = {
      method: value.method,
      params: plainRecord(value.params) ? value.params : {},
      sessionId: typeof value.sessionId === "string" && validSessionId(value.sessionId) ? value.sessionId : null,
    };
    if (event.method === "Target.detachedFromTarget" && typeof event.params.sessionId === "string") this.endSession(event.params.sessionId);
    if (this.eventQueue.length >= this.maxEventQueue) {
      this.fail("cdp_event_queue_overflow");
      return;
    }
    this.eventQueue.push(event);
    this.drainEvents();
  }

  private endSession(sessionId: string): void {
    remember(this.endedSessions, sessionId);
    for (const [id, request] of this.pending) {
      if (request.sessionId !== sessionId) continue;
      this.pending.delete(id); remember(this.endedRequests, id);
      request.reject(sessionLeft());
    }
    for (const request of this.waiting.splice(0)) { if (request.sessionId === sessionId) request.reject(sessionLeft()); else this.waiting.push(request); }
    this.issueWaiting();
  }

  private drainEvents(): void {
    if (this.eventProcessing || this.terminalError) return;
    this.eventProcessing = true;
    void (async () => {
      while (!this.terminalError) {
        const event = this.eventQueue.shift();
        if (!event) break;
        for (const listener of [...this.listeners]) {
          if (!this.listeners.has(listener)) continue;
          try { await listener(event); } catch { /* Event consumers are isolated. */ }
        }
      }
    })().finally(() => {
      this.eventProcessing = false;
      if (!this.terminalError && this.eventQueue.length > 0) this.drainEvents();
    });
  }

  private async writePayload(payload: Buffer): Promise<void> {
    if (this.terminalError) throw this.terminalError;
    let accepted: boolean;
    try {
      accepted = this.writable.write(payload);
    } catch {
      throw new CdpTransportError("cdp_write_failed");
    }
    if (!accepted) {
      try {
        await waitForDrain(this.writable);
      } catch {
        throw new CdpTransportError("cdp_write_failed");
      }
    }
  }

  private allocateId(): number {
    const id = this.nextId;
    this.nextId = this.nextId === Number.MAX_SAFE_INTEGER ? 1 : this.nextId + 1;
    return id;
  }

  private fail(code: CdpTransportErrorCode): void {
    if (this.terminalError) return;
    const error = new CdpTransportError(code);
    this.terminalError = error;
    this.buffer = Buffer.alloc(0);
    this.discardingOversizedRead = false;
    this.eventQueue.length = 0;
    this.detachListeners();
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    for (const request of this.waiting.splice(0)) request.reject(error);
    this.listeners.clear();
  }

  private detachListeners(): void {
    this.readable.off("data", this.handleData);
    this.readable.off("end", this.handleEnd);
    // Pipes can emit a final ECONNRESET after end/close. Keep the idempotent
    // terminal handler until the stream is collected; never crash its owner.
    this.readable.off("close", this.handleClose);
    this.writable.off("close", this.handleClose);
  }
}

function waitForDrain(writable: Writable): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const drained = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new CdpTransportError("cdp_write_failed")); };
    const cleanup = () => {
      writable.off("drain", drained);
      writable.off("error", failed);
      writable.off("close", failed);
    };
    writable.once("drain", drained);
    writable.once("error", failed);
    writable.once("close", failed);
  });
}

function boundedInteger(value: number | undefined, fallback: number, maximum: number): number {
  return Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= maximum ? Number(value) : fallback;
}

function plainRecord(value: unknown): value is CdpParams {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validMethod(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_.]{0,127}$/u.test(value);
}

function validSessionId(value: string): boolean {
  return value.length > 0 && value.length <= 256 && /^[A-Za-z0-9._:-]+$/u.test(value);
}

function remember<T>(set: Set<T>, value: T): void {
  set.add(value);
  if (set.size > 1024) set.delete(set.values().next().value as T);
}
