import { spawn, spawnSync } from "node:child_process";

export type ProcessTableEntry = Readonly<{
  pid: number;
  parentPid: number;
  executable: string | null;
  commandLine: string | null;
}>;
const OUTPUT_LIMIT = 4 * 1024 * 1024;

/** A scan is a fresh proof input. No negative-result cache survives a launch. */
export async function readProcessTable(options: { ownership: boolean; signal?: AbortSignal; timeoutMs?: number; platform?: NodeJS.Platform } ): Promise<readonly ProcessTableEntry[]> {
  const platform = options.platform ?? process.platform, [command, args] = tableCommand(platform, options.ownership);
  return parseTable(await boundedProcessOutput(command, args, options), platform, options.ownership);
}

/** The same scan for the identity command, whose profile copy proves closure again between its own synchronous steps. */
export function readProcessTableSync(platform: NodeJS.Platform, ownership: boolean): readonly ProcessTableEntry[] {
  const [command, args] = tableCommand(platform, ownership);
  const { error, status, signal, stdout } = spawnSync(command, platform === "win32" ? ["-ExecutionPolicy", "Bypass", ...args] : args,
    { encoding: "utf8", windowsHide: true, maxBuffer: OUTPUT_LIMIT });
  if (error || status !== 0 || signal !== null || Buffer.byteLength(stdout, "utf8") >= OUTPUT_LIMIT) throw new Error("process_table_failed");
  return parseTable(stdout, platform, ownership);
}

/** `ownership` asks for command lines too, which say whose browser a process is. */
function tableCommand(platform: NodeJS.Platform, ownership: boolean): [string, string[]] {
  if (platform === "win32") return ["powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command",
    `$ErrorActionPreference='Stop'; ConvertTo-Json -InputObject @(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -gt 0 } | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath${ownership ? ",CommandLine" : ""}) -Compress -Depth 3`]];
  if (platform !== "linux" && platform !== "darwin") throw new Error("process_table_unsupported");
  return ["ps", ["-axww", "-o", "pid=", "-o", "ppid=", "-o", ownership ? "command=" : "comm="]];
}

function parseTable(output: string, platform: NodeJS.Platform, ownership: boolean): readonly ProcessTableEntry[] {
  let rows: ProcessTableEntry[];
  if (platform === "win32") {
    const parsed: unknown = JSON.parse(output.replace(/^\uFEFF/u, ""));
    if (!Array.isArray(parsed)) throw new Error("process_table_malformed");
    rows = parsed.map(row => {
      if ([row.Name, row.ExecutablePath, ...(ownership ? [row.CommandLine] : [])].includes(undefined)) throw new Error("process_table_malformed");
      return { pid: row.ProcessId, parentPid: row.ParentProcessId, executable: row.ExecutablePath ?? row.Name, commandLine: ownership ? row.CommandLine : null };
    });
  } else rows = output.trim().split(/\r?\n/u).map(line => {
    const match = /^\s*(\d+)\s+(\d+)\s+(.+)$/u.exec(line);
    if (!match) throw new Error("process_table_malformed");
    return { pid: Number(match[1]), parentPid: Number(match[2]), executable: ownership ? null : match[3]!, commandLine: ownership ? match[3]! : null };
  });
  const ids = new Set<number>();
  if (!rows.length || rows.length > 32768) throw new Error("process_table_malformed");
  for (const row of rows) {
    if (!Number.isSafeInteger(row.pid) || row.pid <= 0 || ids.has(row.pid) || !Number.isSafeInteger(row.parentPid) || row.parentPid < 0
      || !validField(row.executable) || !validField(row.commandLine)) throw new Error("process_table_malformed");
    ids.add(row.pid);
  }
  return rows;
}
function validField(value: unknown): boolean { return value === null || typeof value === "string" && value.length <= 131072 && !value.includes("\0"); }

/** Bounded asynchronous helper; deadline kills only the child created here. */
export function boundedProcessOutput(command: string, args: readonly string[], options: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<string> {
  options.signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    const chunks: Buffer[] = []; let bytes = 0; let failure: string | undefined;
    const fail = (code: string) => {
      failure ??= code; child.kill(); child.stdout.destroy();
    };
    const abort = () => fail("process_table_cancelled");
    const timer = setTimeout(() => fail("process_table_timeout"), options.timeoutMs ?? 5000);
    options.signal?.addEventListener("abort", abort, { once: true });
    const cleanup = () => { clearTimeout(timer); options.signal?.removeEventListener("abort", abort); };
    child.stdout.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes >= OUTPUT_LIMIT) fail("process_table_truncated"); else chunks.push(chunk);
    });
    child.on("error", () => { cleanup(); reject(new Error("process_table_failed")); });
    child.on("close", code => {
      cleanup(); if (failure || code !== 0) reject(new Error(failure ?? "process_table_failed"));
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    if (options.signal?.aborted) abort();
  });
}
