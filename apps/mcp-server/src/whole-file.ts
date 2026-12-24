import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Put `text` in place of `file` in one step, readable by this user only: a reader, or a crash, sees the old file or
 * the new one, never part of one or none. */
export function writeWhole(file: string, text: string): void {
  const staged = `${file}.${process.pid}.${randomBytes(16).toString("hex")}.tmp`;
  const handle = fs.openSync(staged, "wx", 0o600);
  try {
    try { fs.writeFileSync(handle, text, "utf8"); fs.fchmodSync(handle, 0o600); fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
    fs.renameSync(staged, file);
  } catch (error) { fs.rmSync(staged, { force: true }); throw error; }
}

/** The same, asynchronous. `beforeRename` is the last moment to refuse. */
export async function publishWhole(file: string, data: string | Buffer, beforeRename?: () => Promise<void>): Promise<void> {
  const staged = `${file}.${randomBytes(16).toString("hex")}.stage`;
  const handle = await fs.promises.open(staged, "wx", 0o600);
  try {
    try { await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
    await beforeRename?.();
    await fs.promises.rename(staged, file);
  } finally { await fs.promises.unlink(staged).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; }); }
}

/** The folder itself, no link on the way to it, with the permissions `level` asks for: private is this user's alone,
 * shared may be read but not written by others. Windows has no such mode bits. */
export async function plainDirectory(directory: string, errorCode: string, level?: "private" | "shared"): Promise<string> {
  const resolved = path.resolve(directory);
  const stat = await fs.promises.lstat(resolved);
  if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.promises.realpath(resolved) !== resolved) throw new Error(errorCode);
  if (process.platform !== "win32" && level !== undefined
    && ((stat.mode & (level === "private" ? 0o077 : 0o022)) !== 0 || stat.uid !== process.getuid?.())) throw new Error(errorCode);
  return resolved;
}

/** Put a finished staging folder in place. One that is already there, from a concurrent first setup, stays; the caller checks it. */
export async function publishDirectory(stage: string, directory: string): Promise<boolean> {
  try { await fs.promises.rename(stage, directory); return true; }
  catch (error) { if (!["EEXIST", "ENOTEMPTY", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error; return false; }
}

/** Remove a staging folder that was not published: only the exact folder made there and only the files put in it. */
export async function removeStage(stage: string, identity: fs.Stats, files: readonly string[]): Promise<void> {
  const current = await fs.promises.lstat(stage).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return undefined; throw error; });
  if (!current) return;
  const parent = path.dirname(path.resolve(stage));
  if (await fs.promises.realpath(parent) !== parent || await fs.promises.realpath(stage) !== path.resolve(stage)
    || !current.isDirectory() || current.isSymbolicLink() || current.ino !== identity.ino || current.dev !== identity.dev) throw new Error("stage_changed");
  for (const file of files) await fs.promises.unlink(path.join(stage, file)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
  await fs.promises.rmdir(stage);
}
