import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { assertProfileStore, ownerIsLive, type ProfileStore } from "./profile-store.ts";

export const STORE_TRANSACTION_STALE_MS = 120_000;
/** How often a held store or identity is looked at again. A folder watch is no use here: macOS starts one late and never
 * tells of what went before, so a store freed at once was waited for until the deadline. */
export const STORE_RETRY_MS = 20;

/** Recover a dead copy/create transaction from metadata only; never inspect browser files. Every session start asks, while
 * other servers take and free the store: a lock that goes or is being written meanwhile is theirs, and no error. */
export function recoverProfileTransaction(store: ProfileStore): "available" | "busy" | "recovered" {
  assertProfileStore(store);
  const filename = path.join(store.root, ".newton-browser-profile-store.lock");
  let stat: fs.BigIntStats, text: string;
  try {
    stat = fs.lstatSync(filename, { bigint: true });
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1n || stat.size > 4096n) throw new Error("profile_transaction_invalid");
    text = fs.readFileSync(filename, "utf8");
  } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return "available"; throw error; }
  // Made and not yet written, or left so by a server that died in between: it had begun nothing.
  if (!text) {
    if (Date.now() - Number(stat.mtimeMs) < STORE_TRANSACTION_STALE_MS) return "busy";
    fs.rmSync(filename, { force: true });
    return "recovered";
  }
  const lock = JSON.parse(text);
  const owner = JSON.parse(fs.readFileSync(path.join(store.root, ".newton-browser-profile-store"), "utf8"));
  if (lock.version !== 1 || !Number.isSafeInteger(lock.pid) || lock.pid <= 0 || !/^[a-f0-9]{64}$/.test(lock.nonce) || lock.storeNonce !== owner.nonce) throw new Error("profile_transaction_invalid");
  // Store transactions are short and a copy is killed after 60 s, so another sandbox's lock older than
  // STORE_TRANSACTION_STALE_MS belongs to a dead host. A same-namespace owner is probed by PID.
  if (ownerIsLive({ pid: lock.pid, pidNamespace: lock.pidNamespace, createdAt: lock.createdAt ?? new Date(Number(stat.mtimeMs)).toISOString() }, STORE_TRANSACTION_STALE_MS)) return "busy";
  const claimed = path.join(store.root, `.recovering-${randomUUID()}`);
  try { fs.renameSync(filename, claimed); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return "busy"; throw error; }
  const after = fs.lstatSync(claimed, { bigint: true });
  if (after.dev !== stat.dev || after.ino !== stat.ino || JSON.parse(fs.readFileSync(claimed, "utf8")).nonce !== lock.nonce) throw new Error("profile_transaction_changed");
  // Only staging identities with this exact dead creator and this store's marker qualify.
  for (const name of fs.readdirSync(store.root)) {
    if (!/^\.staging-nbi_[a-f0-9]{32}-[a-zA-Z0-9]+$/.test(name)) continue;
    const directory = path.join(store.root, name), markerFile = path.join(directory, ".newton-browser-profile-identity");
    const directoryStat = fs.lstatSync(directory, { bigint: true });
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || !fs.existsSync(markerFile)) continue;
    const markerStat = fs.lstatSync(markerFile);
    if (!markerStat.isFile() || markerStat.isSymbolicLink() || markerStat.nlink !== 1 || markerStat.size > 4096) continue;
    const marker = JSON.parse(fs.readFileSync(markerFile, "utf8"));
    if (marker.ownerPid !== lock.pid || (marker.ownerPidNamespace ?? null) !== (lock.pidNamespace ?? null) || marker.storeNonce !== owner.nonce || marker.type !== "identity"
      || marker.dev !== String(directoryStat.dev) || marker.ino !== String(directoryStat.ino)) continue;
    if (path.dirname(fs.realpathSync.native(directory)) !== store.root) throw new Error("profile_transaction_path_changed");
    fs.rmSync(directory, { recursive: true });
  }
  fs.unlinkSync(claimed);
  return "recovered";
}
