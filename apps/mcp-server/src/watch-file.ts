// browser.watch with notify file: the host follows the watch itself and appends each change, then its end, as one
// JSON line to a private file the agent's harness can follow (Claude Code's Monitor on `tail -F`, or a background
// `tail -F … | head -n 1` that finishes on the first change), so the agent can work or idle until the page changes.
// The lines carry untrusted page text, as the tool result does. Files are 0600 in a 0700 directory beside the host's
// other data; a file is kept a day after its watch ended so a late follower still reads the end.
import fs from "node:fs";
import path from "node:path";

import type { SessionEngine } from "@newton-browser/driver/session-engine";

const KEEP_MS = 24 * 60 * 60_000;
const WAIT_MS = 60_000;

/** Start following `watchId` into its file and return the file's path. */
export function followWatch(directory: string, session: SessionEngine, watchId: string): string {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.chmodSync(directory, 0o700);
  removeOld(directory);
  const file = path.join(directory, `${session.sessionId}-${watchId}.jsonl`);
  // Exclusive: a watch's file is never shared with another or appended to by a stale follower.
  fs.closeSync(fs.openSync(file, "wx", 0o600));
  void (async () => {
    for (;;) {
      let result: Awaited<ReturnType<SessionEngine["watches"]["wait"]>>;
      try { result = await session.watches.wait(watchId, WAIT_MS); }
      catch { result = { watchId, state: "ended", reason: "session_stopped" }; }
      if (result.state === "unchanged") continue;
      try { fs.appendFileSync(file, `${JSON.stringify({ ...result, sessionId: session.sessionId, at: new Date().toISOString() })}\n`, { mode: 0o600 }); }
      catch { session.watches.stop(watchId); return; }
      if (result.state === "ended") return;
    }
  })();
  return file;
}

function removeOld(directory: string): void {
  const now = Date.now();
  for (const name of fs.readdirSync(directory)) {
    if (!name.endsWith(".jsonl")) continue;
    const file = path.join(directory, name);
    try { if (now - fs.lstatSync(file).mtimeMs > KEEP_MS) fs.unlinkSync(file); } catch { /* another host removed it */ }
  }
}
