/** Private adapter surface. Never exposed as an MCP method or model command. */
export interface EngineWire {
  send(method: string, params?: Record<string, unknown>, sessionId?: string | null): Promise<Record<string, unknown>>;
  onEvent(listener: (event: { method: string; params: Record<string, unknown>; sessionId: string | null }) => void | Promise<void>): () => void;
}
export interface EngineConnection {
  /** Private owned process only; borrowed tab adapters never grant browser discovery. */
  readonly ownsBrowser?: boolean;
  /** A tab of the operator's own browser: usually in the background, where Chromium runs no frames. */
  readonly borrowedTab?: boolean;
  /** Auto-attached frames may start paused until resumed (the adapter forwards Runtime.runIfWaitingForDebugger), so a
   * frame's first requests are recorded. Owned browsers always may. */
  readonly resumesTargets?: boolean;
  /** The adapter emits only pages already claimed by this connection's owner. */
  readonly tracksOwnedPages?: boolean;
  /** Borrowed tab only: the adapter opens a link's address in a background tab of the session (Newton.openLink). */
  readonly opensLinks?: boolean;
  /** Sites the cloned login source holds cookies for (domains only), when the session starts from one. */
  readonly loginSites?: readonly string[];
  /** Private owned process only: the session's own folder where downloads are saved, removed with the session. */
  readonly downloadDirectory?: string;
  /** Behind a proxy of the host's: why this address's site was not reached, which the browser is not told. */
  whyNotLoaded?(url: string): string | undefined;
  /** Borrowed tab only: from now on, closing the connection leaves a tab open that a person has in front. */
  leaveShownTabs?(): void;
  /** Borrowed tab only: ends the link to the tab and leaves the tab as it is, for a page that no longer answers. */
  drop?(): void;
  readonly wire: EngineWire;
  readonly rootTargetId: string;
  readonly epoch: string;
  readonly claimGeneration: number;
  readonly signal: AbortSignal;
  close(): Promise<void>;
}
