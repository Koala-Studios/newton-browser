import { randomBytes } from "node:crypto";
import fs from "node:fs";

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
