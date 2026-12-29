import path from "node:path";

import { readProcessTable, readProcessTableSync, type ProcessTableEntry } from "./process-table.ts";
import type { IdentityLeaseClosureVerifier, SourceClosureVerifier } from "./profile-store.ts";

const PROCESS_COUNT_LIMIT = 32_768;
const PROCESS_FIELD_LIMIT = 128 * 1024;

export type ProcessListProvider = (platform: NodeJS.Platform) => readonly ProcessTableEntry[];

export type ClosureVerifierOptions = Readonly<{
  browserFamily: "chrome" | "edge";
  platform?: NodeJS.Platform;
  processListProvider?: ProcessListProvider;
}>;

/** No process of the family runs at all: the proof before a person's own browser profile is copied. */
export function createProfileSourceClosureVerifier(options: ClosureVerifierOptions): SourceClosureVerifier {
  const family = options?.browserFamily;
  const platform = options?.platform ?? process.platform;
  // Windows detection reads the executable only: other processes' arguments may hold line breaks and are not needed.
  const provider = options?.processListProvider ?? (from => readProcessTableSync(from, from !== "win32"));
  return (source) => {
    try {
      if ((family !== "chrome" && family !== "edge") || !supportedPlatform(platform)
        || typeof provider !== "function" || !validSource(source, platform)) return false;
      const processes = provider(platform);
      if (!Array.isArray(processes) || processes.length > PROCESS_COUNT_LIMIT) return false;
      for (const entry of processes) {
        if (!validEntry(entry, false)) return false;
        const detected = detectBrowserFamilies(entry);
        // Deliberately exempt no PID, including Newton's own. Without an
        // independently proven executable + profile binding, exclusion could
        // turn an active source into a false closure proof.
        if (detected.size > 1 || detected.has(family)) return false;
      }
      return true;
    } catch {
      return false;
    }
  };
}

export async function freshIdentityClosureVerifier(browserFamily: "chrome" | "edge"): Promise<IdentityLeaseClosureVerifier> {
  const table = await readProcessTable({ ownership: true });
  return createIdentityLeaseClosureVerifier({ browserFamily, processListProvider: () => table });
}

/** No process descends from the recorded host or uses this exact Newton identity; the person's own browser may run. */
export function createIdentityLeaseClosureVerifier(
  options: ClosureVerifierOptions,
): IdentityLeaseClosureVerifier {
  const family = options?.browserFamily;
  const platform = options?.platform ?? process.platform;
  const provider = options?.processListProvider ?? (from => readProcessTableSync(from, true));
  return (source) => {
    try {
      if ((family !== "chrome" && family !== "edge") || !supportedPlatform(platform)
        || typeof provider !== "function" || !validSource(source, platform)
        || !Number.isSafeInteger(source.recordedHostPid) || source.recordedHostPid <= 0) return false;
      const processes = provider(platform);
      if (!Array.isArray(processes) || processes.length > PROCESS_COUNT_LIMIT) return false;
      const byPid = new Map<number, ProcessTableEntry>();
      for (const entry of processes) {
        if (!validEntry(entry, true) || byPid.has(entry.pid)) return false;
        byPid.set(entry.pid, entry);
      }
      if (byPid.has(source.recordedHostPid)) return false;
      for (const entry of processes) {
        if (descendsFrom(entry, source.recordedHostPid, byPid)) return false;
        const detected = detectBrowserFamilies(entry);
        if (detected.size > 1) return false;
        if (!detected.has(family)) continue;
        if (entry.commandLine === null) return false;
        if (usesExactUserDataRoot(entry.commandLine, source.userDataRoot, platform)) return false;
      }
      return true;
    } catch {
      return false;
    }
  };
}

function descendsFrom(
  entry: ProcessTableEntry,
  recordedHostPid: number,
  byPid: ReadonlyMap<number, ProcessTableEntry>,
): boolean {
  let parentPid = entry.parentPid;
  const seen = new Set<number>([entry.pid]);
  for (let depth = 0; depth <= byPid.size; depth += 1) {
    if (parentPid === recordedHostPid) return true;
    if (parentPid === 0) return false;
    if (seen.has(parentPid)) throw new Error("process_table_cycle");
    seen.add(parentPid);
    const parent = byPid.get(parentPid);
    if (!parent) return false;
    parentPid = parent.parentPid;
  }
  throw new Error("process_table_cycle");
}

function usesExactUserDataRoot(commandLine: string, userDataRoot: string, platform: NodeJS.Platform): boolean {
  const normalize = (value: string): string => {
    const slashed = platform === "win32" ? value.replaceAll("\\", "/") : value;
    return platform === "win32" ? slashed.toLocaleLowerCase("en-US") : slashed;
  };
  const command = normalize(commandLine);
  const root = normalize(platform === "win32" ? path.win32.resolve(userDataRoot) : path.posix.resolve(userDataRoot));
  const marker = "--user-data-dir=";
  let offset = command.indexOf(marker);
  while (offset >= 0) {
    const before = offset === 0 ? "" : command[offset - 1] ?? "";
    if (!before || /[\s"']/u.test(before)) {
      const valueStart = offset + marker.length;
      const innerQuote = command[valueStart];
      const outerQuote = before === '"' || before === "'" ? before : "";
      const quote = innerQuote === '"' || innerQuote === "'" ? innerQuote : outerQuote;
      const contentStart = innerQuote === '"' || innerQuote === "'" ? valueStart + 1 : valueStart;
      const whitespaceOffset = command.slice(contentStart).search(/\s/u);
      const contentEnd = quote
        ? command.indexOf(quote, contentStart)
        : whitespaceOffset < 0 ? -1 : contentStart + whitespaceOffset;
      const valueEnd = contentEnd < 0 ? command.length : contentEnd;
      if (command.slice(contentStart, valueEnd) === root) return true;
    }
    offset = command.indexOf(marker, offset + marker.length);
  }
  return false;
}

function detectBrowserFamilies(entry: ProcessTableEntry): Set<"chrome" | "edge"> {
  const families = new Set<"chrome" | "edge">();
  const executable = entry.executable?.toLocaleLowerCase("en-US") ?? "";
  const leadingCommand = entry.executable === null
    ? leadingProcessCommand(entry.commandLine ?? "").toLocaleLowerCase("en-US")
    : "";
  const evidence = executable || leadingCommand;
  if (/(?:^|[\\/])(?:google chrome(?:\.app)?|google-chrome(?:-[a-z]+)?|chromium(?:-browser)?|chrome)(?:\.exe)?(?:$|[\\/])/u.test(evidence)) {
    families.add("chrome");
  }
  if (/(?:^|[\\/])(?:microsoft edge(?:\.app)?|msedge)(?:\.exe)?(?:$|[\\/])/u.test(evidence)) {
    families.add("edge");
  }
  return families;
}

function leadingProcessCommand(commandLine: string): string {
  const trimmed = commandLine.trimStart();
  if (!trimmed) return "";
  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    const end = trimmed.indexOf(quote, 1);
    return end > 1 ? trimmed.slice(1, end) : "";
  }
  // Linux Chromium executables do not contain spaces. macOS app bundles do;
  // match their fixed leading bundle path without inspecting later arguments.
  const mac = /^((?:\/Applications\/(?:Google Chrome|Microsoft Edge)\.app|\/.+?\/browser-app\/(?:chrome|edge)-[a-f0-9]{12}\/(?:Google Chrome|Microsoft Edge)\.app)\/Contents\/MacOS\/(?:Google Chrome|Microsoft Edge))(?:\s|$)/iu.exec(trimmed);
  if (mac?.[1]) return mac[1];
  return trimmed.split(/\s+/u, 1)[0] ?? "";
}

function validEntry(value: unknown, commandLineBreaks: boolean): value is ProcessTableEntry {
  if (!record(value) || !Number.isSafeInteger(value.pid) || Number(value.pid) <= 0
    || !Number.isSafeInteger(value.parentPid) || Number(value.parentPid) < 0) return false;
  if (value.executable !== null && !validField(value.executable)) return false;
  if (value.commandLine !== null && !validField(value.commandLine, commandLineBreaks)) return false;
  return value.executable !== null || value.commandLine !== null;
}

function validField(value: unknown, allowLineBreaks = false): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= PROCESS_FIELD_LIMIT
    && !value.includes("\0") && (allowLineBreaks || (!value.includes("\n") && !value.includes("\r")));
}

function validSource(source: Readonly<{ userDataRoot: string; profileDirectory: string }>, platform: NodeJS.Platform): boolean {
  const paths = platform === "win32" ? path.win32 : path.posix;
  return Boolean(source && typeof source.userDataRoot === "string" && paths.isAbsolute(source.userDataRoot)
    && source.userDataRoot.length <= PROCESS_FIELD_LIMIT && !source.userDataRoot.includes("\0")
    && typeof source.profileDirectory === "string" && source.profileDirectory.length > 0
    && source.profileDirectory.length <= 128 && paths.basename(source.profileDirectory) === source.profileDirectory
    && !source.profileDirectory.includes("\0"));
}

function supportedPlatform(platform: NodeJS.Platform): boolean {
  return platform === "win32" || platform === "darwin" || platform === "linux";
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
