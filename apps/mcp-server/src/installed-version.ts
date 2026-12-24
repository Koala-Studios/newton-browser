import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { configDirectory, ensureConfigDirectory } from "./config.ts";

/** What the last `install` registered. Clients keep their server running for days, so without this an installed fix
 * reaches a session only once its client is started again (of the 2,211 calls after one release, 1,545 ran an older one). */
export type InstalledVersion = Readonly<{ entry: string; version: string; at: string }>;
const RECORD = "installed.json";

export function recordInstalledVersion(input: { entry: string; version: string }, directory = configDirectory()): void {
  const file = path.join(ensureConfigDirectory(directory), RECORD), staged = `${file}.${process.pid}`;
  fs.writeFileSync(staged, `${JSON.stringify({ entry: input.entry, version: input.version, at: new Date().toISOString() })}\n`, { flag: "w", mode: 0o600 });
  fs.renameSync(staged, file);
}

/** The version installed after `since` (ms), when it is this product's, whole and only this user's to write. */
export function installedSince(since: number, directory = configDirectory()): InstalledVersion | undefined {
  try {
    const { entry, version, at } = JSON.parse(ownFile(path.join(directory, RECORD))) as Record<string, unknown>;
    if (typeof entry !== "string" || !path.isAbsolute(entry) || typeof version !== "string" || typeof at !== "string" || !(Date.parse(at) > since)) return undefined;
    ownFile(entry);
    const manifest = JSON.parse(ownFile(path.resolve(path.dirname(entry), "..", "package.json"))) as Record<string, unknown>;
    return manifest.name === "newton-browser" && manifest.version === version ? { entry, version, at } : undefined;
  } catch { return undefined; }
}

function ownFile(file: string): string {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o022) !== 0)) throw new Error("installed_version_invalid");
  return fs.readFileSync(file, "utf8");
}

/** The version in the address: a package replaced in place would otherwise come back as the one already loaded. */
export const importEntry = ({ entry, version, at }: InstalledVersion): Promise<unknown> => import(`${pathToFileURL(entry).href}?${encodeURIComponent(`${version} ${at}`)}`);
