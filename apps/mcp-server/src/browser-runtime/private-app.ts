import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { BrowserExecutable } from "./browser-discovery.ts";
import { readProcessTableSync } from "./process-table.ts";

const FOLDER = "browser-app";
/** How long an attempt at the copy keeps others from trying: one that was cut off, or whose copy did not work. */
const ATTEMPT_MS = 60 * 60_000;
/** How long after a server starts it makes the copy, so that neither its first session nor a one-off command pays for it. */
const LATER_MS = 10_000;

/**
 * The program a hidden browser runs from. A Mac holds one running copy of an app for the app itself: while a hidden
 * Chrome ran from /Applications, opening Chrome from the Dock went to the hidden one, which has no window, and the
 * person's own Chrome did not start. So hidden browsers run from a copy beside our other files. It shares its disk
 * blocks with the original (an APFS clone) and keeps its signature, and for the name macOS goes on choosing the one in
 * /Applications. Chrome draws nothing from a folder not named `.app`.
 *
 * Until the copy is there (`preparePrivateBrowser`), sessions use that of the version before, or the installed app. So
 * do other systems, and a browser the caller chose.
 */
export function privateBrowserExecutable(executable: BrowserExecutable, directory: string, platform: NodeJS.Platform = process.platform): string {
  const app = installedApp(executable, directory, platform);
  if (!app) return executable.path;
  return [app.copy, ...app.others].map(copy => path.join(copy, app.bundleName, app.inside)).find(program => fs.existsSync(program)) ?? executable.path;
}

type InstalledApp = Readonly<{ bundle: string; bundleName: string; inside: string; folder: string; copy: string; others: string[] }>;
function installedApp(executable: BrowserExecutable, directory: string, platform: NodeJS.Platform): InstalledApp | undefined {
  const [, bundle, inside] = /^(.+\.app)\/(Contents\/MacOS\/[^/]+)$/u.exec(executable.path) ?? [];
  if (platform !== "darwin" || executable.source !== "system" || !bundle || !inside) return undefined;
  try {
    // An update replaces the app's files, so what they are names the copy.
    const facts = [executable.path, path.join(bundle, "Contents", "Info.plist")].map(file => { const stat = fs.statSync(file); return `${stat.ino}:${stat.mtimeMs}:${stat.size}`; });
    const folder = path.join(directory, FOLDER), name = `${executable.family}-${createHash("sha256").update(facts.join(" ")).digest("hex").slice(0, 12)}`;
    const made = fs.existsSync(folder) ? fs.readdirSync(folder).filter(entry => entry !== name && new RegExp(`^${executable.family}-[a-f0-9]{12}$`, "u").test(entry)) : [];
    return { bundle, bundleName: path.basename(bundle), inside, folder, copy: path.join(folder, name), others: made.map(entry => path.join(folder, entry)) };
  } catch { return undefined; }
}

/** Has a server make the copy for the installed version, a moment after it started. */
export function preparePrivateBrowserLater(find: () => BrowserExecutable | null, directory: string): void {
  if (process.platform !== "darwin") return;
  setTimeout(() => { try { const executable = find(); if (executable) preparePrivateBrowser(executable, directory); } catch { /* the installed app serves */ } }, LATER_MS).unref();
}

/**
 * Makes the copy in the background, unless it is there or somebody is at it. It takes its name, and so is used, only
 * once it has drawn a page: macOS checks a new program for some 13 seconds the first time, and a Chrome to come may
 * refuse to run from here.
 */
export function preparePrivateBrowser(executable: BrowserExecutable, directory: string, platform: NodeJS.Platform = process.platform): void {
  const app = installedApp(executable, directory, platform);
  if (!app) return;
  if (fs.existsSync(app.copy)) { removeUnused(app.others); return; }
  fs.mkdirSync(app.folder, { recursive: true, mode: 0o700 });
  // Where the disk cannot share blocks a copy would take over a gigabyte.
  if (fs.statSync(app.folder).dev !== fs.statSync(app.bundle).dev) return;
  const staged = path.join(app.folder, `.${path.basename(app.copy)}`);
  try { fs.mkdirSync(staged, { mode: 0o700 }); } catch {
    if (Date.now() - fs.statSync(staged).birthtimeMs < ATTEMPT_MS) return;
    fs.rmSync(staged, { recursive: true, force: true }); fs.mkdirSync(staged, { mode: 0o700 });
  }
  const child = spawn("/bin/sh", ["-c", PREPARE, "sh", app.bundle, staged, app.bundleName, app.inside, app.copy], { detached: true, stdio: "ignore" });
  child.on("error", () => undefined); child.unref();
}
const PREPARE = `cd "$2" && /bin/mkdir app && /bin/cp -Rc "$1" "app/$3" && /usr/bin/mkfifo page || exit
"$2/app/$3/$4" --headless=new --user-data-dir="$2/profile" --no-first-run --disable-features=MacAppCodeSignClone --use-mock-keychain --dump-dom "data:text/html,<p>drawn</p>" > page &
browser=$!; (/bin/sleep 90; kill -9 $browser) & limit=$!
/usr/bin/grep -q "<p>drawn</p>" page; drew=$?
kill $limit; kill -9 $browser; wait $browser
if [ $drew = 0 ]; then /bin/mv app "$5" && cd / && /bin/rm -rf "$2"; else /bin/rm -rf app profile page; fi`;

/** Copies of versions since replaced, once no browser runs from them. */
function removeUnused(copies: readonly string[]): void {
  if (!copies.length) return;
  try {
    const running = readProcessTableSync("darwin", true).map(entry => entry.commandLine ?? "");
    for (const copy of copies) if (!running.some(command => command.startsWith(`${copy}/`))) fs.rmSync(copy, { recursive: true, force: true });
  } catch { /* the next server tries again */ }
}

/** Whether the person has their own Chrome or Edge open on this Mac: one with no profile given and not hidden. Undefined
 * where that is not known. */
export function personBrowserOpen(platform: NodeJS.Platform = process.platform, commands?: readonly string[]): boolean | undefined {
  if (platform !== "darwin") return undefined;
  try {
    return (commands ?? readProcessTableSync("darwin", true).map(entry => entry.commandLine ?? "")).some(command =>
      /^\/Applications\/(Google Chrome|Microsoft Edge)\.app\/Contents\/MacOS\/\1(?:\s|$)/u.test(command) && !/\s--(?:headless|user-data-dir|remote-debugging-pipe)\b/u.test(command));
  } catch { return undefined; }
}
