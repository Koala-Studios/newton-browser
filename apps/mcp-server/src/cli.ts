import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from 'node:url';
import {prepareAdapterDirectory,readAdapterDirectory} from './adapter-directory.ts';
import {installNativeLocal} from './native-install.ts';
import {discoverExistingBrowser,discoverExistingDirectory,nativeAdvertisements,existingConnectionId} from './existing-connection.ts';
import {developmentUpdateControl} from './adapter-update-control.ts';
import {updateInstalledAdapter,recoverInstalledAdapter} from './adapter-update-transaction.ts';
import {openUpdateJournal} from './adapter-update-journal.ts';
import { discoverBrowserExecutable } from "./browser-runtime/browser-discovery.ts";
import { dispatchIdentityCommand } from "./browser-runtime/identity-cli.ts";
import { createIdentityLeaseClosureVerifier } from "./browser-runtime/identity-lease-closure.ts";
import { createProfileSourceClosureVerifier } from "./browser-runtime/profile-closure.ts";
import { openProfileStore } from "./browser-runtime/profile-store.ts";
import { LoginSource } from "./browser-runtime/login-source.ts";
import { runLiveDoctor, setupBrowser } from "./browser-runtime/setup-cli.ts";
import {
  configDirectory,
  ensureConfigDirectory,
  loadBrowserPreference,
  profileStoreDirectory,
  resolveConfigDirectory,
} from "./config.ts";
import { INSTALL_CLIENTS, type InstallClient, runInstall } from "./install.ts";
import { NEWTON_BROWSER_VERSION, PACKAGE_METADATA } from "./package-metadata.ts";
import { MAX_MCP_IN_FLIGHT_REQUESTS, MAX_MCP_LINE_BYTES, MODERN_MCP_PROTOCOL_VERSION } from "./modern-mcp-stdio.ts";
import { EngineHost } from "./browser-runtime/engine-host.ts";
import { createDefaultEngineHost } from "./browser-runtime/default-engine-host.ts";
import { callBridge, startSocketBridge } from "./socket-bridge.ts";

export { NEWTON_BROWSER_VERSION };
const MINIMUM_NODE_RANGE = PACKAGE_METADATA.nodeRange;
const MINIMUM_NODE_MAJOR = PACKAGE_METADATA.nodeMajor;

export async function handleUtilityCommand(args: string[]): Promise<boolean> {
  if(args[0]==='adapter'){
    const operation=args[1];
    if(!['prepare','setup','status','update','recover'].includes(operation??''))throw utilityError('adapter_invalid_arguments');
    const directory=path.join(configDirectory(),'tab-adapter');
    if(operation==='update'||operation==='recover'){
      const flags=parseUtilityFlags(args.slice(2),new Set(operation==='update'?['--from','--connection','--instance','--tab']:['--connection','--instance','--tab']));
      const connectionId=flags.single('--connection'),instanceId=flags.single('--instance'),tab=flags.single('--tab');
      // recover may omit the connection: the reload that left it pending gave the browser a new connection and instance.
      const named=operation==='update'||connectionId!==undefined||instanceId!==undefined;
      if((named&&(!connectionId||!/^existing_[a-f0-9]{24}$/.test(connectionId)||!instanceId||instanceId.length>256))||!tab||!/^\d+$/.test(tab)||!Number.isSafeInteger(Number(tab))||Number(tab)<=0)throw utilityError('adapter_invalid_arguments');
      const nativeDirectory=path.join(configDirectory(),'tab-adapter-native','connections');
      const connect=async({ticket,signal,bindingRequired}:{ticket:string;signal:AbortSignal;bindingRequired:boolean})=>{
        const current=await currentAdapterConnection(nativeDirectory,operation==='recover',connectionId,instanceId);
        return developmentUpdateControl({directory:nativeDirectory,advertisement:current.advertisement,instanceId:current.instanceId,ticket,smokeTabId:Number(tab),signal,bindingRequired});
      };
      const result=operation==='update'?await updateInstalledAdapter(directory,flags.single('--from')??path.join(path.dirname(fileURLToPath(import.meta.url)),'tab-adapter'),connect):await recoverInstalledAdapter(directory,connect);
      process.stdout.write(JSON.stringify(result)+'\n');return true;
    }
    if(operation==='status'&&args.length!==2)throw utilityError('adapter_invalid_arguments');
    if(operation==='status'){
      let journal;
      try{
        journal=await openUpdateJournal(directory);
        const pending=journal.read();
        if(pending&&pending.phase!=='committed'){
          process.stdout.write(JSON.stringify({state:'recovery_required',phase:pending.phase,directory})+'\n');return true;
        }
      }catch(error){
        if((error as Error).message==='installation_busy'){process.stdout.write(JSON.stringify({state:'updating',directory})+'\n');return true;}
        if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
      }finally{await journal?.close();}
      let installed;
      try{installed=await readAdapterDirectory(directory);}catch(error){
        if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
        process.stdout.write(JSON.stringify({state:'not_installed'})+'\n');return true;
      }
      const connection=await discoverExistingDirectory(path.join(configDirectory(),'tab-adapter-native','connections'));
      process.stdout.write(JSON.stringify({state:connection.available?'ready':'not_ready',extensionId:installed.extensionId,directory:installed.directory,connection})+'\n');return true;
    }
    const setupFlags=parseUtilityFlags(args.slice(2),new Set(['--browser']));
    const browser=setupFlags.single('--browser')??'chrome';
    if(browser!=='chrome'&&browser!=='edge')throw utilityError('adapter_invalid_arguments');
    if(operation==='setup'&&!['win32','linux','darwin'].includes(process.platform))throw utilityError('native_install_platform_unsupported');
    const installed=await prepareAdapterDirectory(directory,path.join(path.dirname(fileURLToPath(import.meta.url)),'tab-adapter'));
    if(operation==='setup')await installNativeLocal(path.join(configDirectory(),'tab-adapter-native'),installed.extensionId,{browser});
    process.stdout.write(JSON.stringify({state:operation==='setup'?'browser_install_required':'prepared',extensionId:installed.extensionId,directory:installed.directory,
      setupPage:`chrome-extension://${installed.extensionId}/setup.html`,...(operation==='setup'?{browser,instructions:`In ${browser}://extensions enable Developer mode, choose Load unpacked, and select the directory shown. This browser installation is needed once.`}:{})})+'\n');
    return true;
  }
  if (args[0] === "bridge") {
    if (args.length !== 1) throw utilityError("bridge_invalid_arguments");
    const directory = ensureConfigDirectory(configDirectory());
    const host = createDefaultEngineHost();
    host.idleMs = EngineHost.SESSION_IDLE_MS;
    host.watchDirectory = path.join(directory, "watches");
    const bridge = await startSocketBridge({ host, directory });
    process.stdout.write(`${JSON.stringify({ state: "listening", socket: bridge.socket, tokenFile: bridge.tokenFile, version: NEWTON_BROWSER_VERSION })}\n`);
    await new Promise<void>(resolve => { for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => resolve()); });
    await bridge.close();
    process.stdout.write(`${JSON.stringify({ state: "stopped" })}\n`);
    return true;
  }
  if (args[0] === "call") {
    const tool = args[1];
    if (!tool || !/^browser\.[a-z.]{1,64}$/u.test(tool)) throw utilityError("call_invalid_arguments");
    const json = args[2] !== undefined && !args[2].startsWith("--") ? args[2] : undefined;
    const flags = parseUtilityFlags(args.slice(json === undefined ? 2 : 3), new Set(["--out"]));
    let toolArguments: unknown;
    try { toolArguments = JSON.parse(json === "-" ? fs.readFileSync(0, "utf8") : json ?? "{}"); }
    catch { throw utilityError("call_invalid_json"); }
    const directory = ensureConfigDirectory(configDirectory());
    const out = path.resolve(flags.single("--out") ?? path.join(directory, "bridge-images"));
    const result = await callBridge({ directory, tool, args: toolArguments, out });
    process.stdout.write(`${JSON.stringify(result.output)}\n`);
    if (result.isError) process.exitCode = 1;
    return true;
  }
  if (args[0] === "--help" || args[0] === "-h" || args[0] === "help") {
    process.stdout.write(`${utilityHelp()}\n`);
    return true;
  }
  if (args[0] === "setup") {
    const flags = parseUtilityFlags(args.slice(1), new Set(["--browser"]));
    const browser = flags.single("--browser");
    if (browser !== "chrome" && browser !== "edge") throw utilityError("setup_invalid_arguments");
    const output = setupBrowser({ browserFamily: browser });
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    return true;
  }
  if (args[0] === "doctor") {
    if (args.length > 2 || (args.length === 2 && args[1] !== "--live")) throw utilityError("doctor_invalid_arguments");
    const report = args[1] === "--live" ? await runLiveDoctor() : await collectDoctorReport();
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return true;
  }
  if (args[0] === "source") {
    const sourceArgs = args.slice(1);
    const operation = sourceArgs[0];
    if (!operation || !["init", "status", "recover", "refresh", "login", "collect"].includes(operation)) throw utilityError("source_invalid_arguments");
    const flags = parseUtilityFlags(sourceArgs.slice(1), new Set(["--id", "--browser"]));
    const sourceId = flags.single("--id");
    const browser = flags.single("--browser");
    if (!sourceId || !/^[a-z0-9_-]{1,80}$/u.test(sourceId) || (browser !== "chrome" && browser !== "edge")) throw utilityError("source_invalid_arguments");
    const directory = ensureConfigDirectory(configDirectory());
    const source = await LoginSource.open(openProfileStore(profileStoreDirectory(process.env, directory)), path.join(directory, "login-sources"), sourceId, browser);
    if (operation === "recover") {
      process.stdout.write(`${JSON.stringify({ state: await source.recoverPublication(), ...(await source.status()) }, null, 2)}\n`);
      return true;
    }
    if (operation === "collect") {
      const retired = await source.collectRetired();
      process.stdout.write(`${JSON.stringify({ state: "collected", retired, ...(await source.status()) }, null, 2)}\n`);
      return true;
    }
    if (operation === "login" || operation === "refresh") {
      const executable = discoverBrowserExecutable({ family: browser, ...(process.env.NEWTON_BROWSER_BROWSER_EXECUTABLE ? { explicitPath: process.env.NEWTON_BROWSER_BROWSER_EXECUTABLE } : {}), env: process.env });
      if (!executable) throw utilityError("source_browser_unavailable");
      const runtime = await source.beginMaintenance(executable.path, false);
      let published = false;
      try {
        process.stdout.write(`${JSON.stringify({ state: "maintenance_ready", sourceId, identityId: runtime.receipt.identityId, browserFamily: browser })}\nPress Enter after completing login, or close the browser to cancel.\n`);
        const requested=await new Promise<boolean>(resolve=>{
          let done=false;
          const finish=(publish:boolean)=>{if(done)return;done=true;process.stdin.off('data',data);process.stdin.off('end',cancel);process.stdin.off('close',cancel);process.off('SIGINT',cancel);process.off('SIGTERM',cancel);process.stdin.pause();resolve(publish);};
          const data=(chunk:Buffer|string)=>{if(String(chunk).includes('\n')||String(chunk).includes('\r'))finish(true);};
          const cancel=()=>finish(false);
          process.stdin.on('data',data);process.stdin.once('end',cancel);process.stdin.once('close',cancel);process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
          void runtime.unavailable.then(cancel,cancel);
          if(process.stdin.readableEnded||process.stdin.destroyed)cancel();else process.stdin.resume();
        });
        if(!requested){process.stdout.write(JSON.stringify({state:'maintenance_cancelled',sourceId})+'\n');return true;}
        const generation = await source.publish(runtime);
        published = true;
        process.stdout.write(`${JSON.stringify({ state: "published", ...generation })}\n`);
      } finally {
        if (!published) await source.cancelMaintenance(runtime);
      }
      return true;
    }
    process.stdout.write(`${JSON.stringify({ state: operation === "init" ? "initialized" : "available", ...(await source.status()) }, null, 2)}\n`);
    return true;
  }
  if (args[0] === "identity") {
    const identityArgs = args.slice(1);
    if (identityArgs.length === 1 && (identityArgs[0] === "--help" || identityArgs[0] === "-h" || identityArgs[0] === "help")) {
      process.stdout.write(`${identityHelp()}\n`);
      return true;
    }
    const identityDirectory = ensureConfigDirectory(configDirectory());
    const browserFamily = identityImportBrowserFamily(identityArgs);
    const output = dispatchIdentityCommand({
      store: openProfileStore(profileStoreDirectory(process.env, identityDirectory)),
      ...(browserFamily ? { sourceClosureVerifier: createProfileSourceClosureVerifier({ browserFamily }) } : {}),
      leaseRecoveryVerifier: (family) => createIdentityLeaseClosureVerifier({ browserFamily: family }),
    }, identityArgs);
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    return true;
  }
  if (args.length === 1 && (args[0] === "--version" || args[0] === "-v")) {
    process.stdout.write(`${NEWTON_BROWSER_VERSION}\n`);
    return true;
  }
  if (args[0] === "install" && args.length >= 2) {
    process.stdout.write(`${runInstallCommand(args.slice(1))}\n`);
    return true;
  }
  return false;
}

function identityHelp(): string {
  return [
    "Newton Browser identities (operator-only)",
    "",
    "  newton-browser identity create --browser <chrome|edge>",
    "  newton-browser identity list",
    "  newton-browser identity import --browser <chrome|edge> --user-data-root <path> --profile-directory <name>",
    "  newton-browser identity lease-inspect --id <identity-id>",
    "  newton-browser identity lease-recover --id <identity-id>",
    "  newton-browser identity delete --id <identity-id>",
  ].join("\n");
}

function utilityHelp(): string {
  return [
    `Newton Browser ${NEWTON_BROWSER_VERSION}`,
    "",
    "Optional browser preference:",
    "  newton-browser adapter prepare [--browser chrome|edge]",
    "  newton-browser adapter setup [--browser chrome|edge]  (user-local native registration)",
    "  newton-browser adapter status",
    "  newton-browser adapter update [--from DIRECTORY] --connection ID --instance EPOCH --tab ID",
    "  newton-browser adapter recover [--connection ID --instance EPOCH] --tab ID",
    "  newton-browser setup --browser <chrome|edge>",
    "  newton-browser source init --id <name> --browser <chrome|edge>",
    "  newton-browser source status --id <name> --browser <chrome|edge>",
    "  newton-browser source login --id <name> --browser <chrome|edge>",
    "  newton-browser source refresh --id <name> --browser <chrome|edge>",
    "  newton-browser source collect --id <name> --browser <chrome|edge>  (remove retired generations)",
    "  newton-browser source recover --id <name> --browser <chrome|edge>",
    "",
    "Identities (operator-only):",
    "  newton-browser identity --help",
    "",
    "MCP client setup:",
    "  newton-browser install <codex|claude-code|generic> [--dry-run] [--force]",
    "",
    "Bridge, when an agent's MCP connection dropped (Unix socket in the data directory, bearer token):",
    "  newton-browser bridge",
    "  newton-browser call <tool> ['<json>' | -] [--out DIRECTORY]",
    "",
    "Diagnostics:",
    "  newton-browser doctor [--live]",
    "  newton-browser --version",
  ].join("\n");
}


function parseUtilityFlags(
  args: readonly string[],
  allowed: ReadonlySet<string>,
  repeated: ReadonlySet<string> = new Set(),
): Readonly<{ single(name: string): string | undefined; many(name: string): readonly string[] }> {
  if (!Array.isArray(args) || args.length > 68 || args.length % 2 !== 0) throw utilityError("utility_invalid_arguments");
  const values = new Map<string, string[]>();
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    const value = args[index + 1];
    if (!name || !value || !allowed.has(name) || value.length > 32_768 || value.includes("\0")) {
      throw utilityError("utility_invalid_arguments");
    }
    const current = values.get(name) ?? [];
    if (current.length > 0 && !repeated.has(name)) throw utilityError("utility_invalid_arguments");
    current.push(value);
    values.set(name, current);
  }
  return Object.freeze({
    single(name: string) {
      const current = values.get(name) ?? [];
      if (current.length > 1) throw utilityError("utility_invalid_arguments");
      return current[0];
    },
    many(name: string) { return Object.freeze([...(values.get(name) ?? [])]); },
  });
}

/**
 * The browser connection an adapter update or recovery talks to. Recovery falls back to the browser's only current
 * connection when the named one is gone (an extension reload replaces both IDs), reading its instance from the browser.
 */
export async function currentAdapterConnection(nativeDirectory:string,recovering:boolean,connectionId?:string,instanceId?:string,
  discover:(advertisement:string)=>Promise<{instanceId?:string}>=discoverExistingBrowser):Promise<{advertisement:string;instanceId:string}>{
  const files=await nativeAdvertisements(nativeDirectory);
  const advertisement=connectionId?files.find(file=>existingConnectionId(file)===connectionId):undefined;
  if(advertisement&&instanceId)return {advertisement,instanceId};
  if(!recovering)throw utilityError('browser_connection_missing');
  // More than one browser: `adapter status` lists their connection and instance IDs to pass.
  if(files.length!==1)throw utilityError(files.length?'browser_connection_ambiguous':'browser_connection_missing');
  const current=await discover(files[0]!);
  if(!current.instanceId)throw utilityError('browser_connection_missing');
  return {advertisement:files[0]!,instanceId:current.instanceId};
}

function utilityError(code: string): Error & { code: string } {
  return Object.assign(new Error(code), { code });
}

function identityImportBrowserFamily(args: readonly string[]): "chrome" | "edge" | null {
  if (args[0] !== "import") return null;
  const index = args.indexOf("--browser");
  const value = index >= 0 ? args[index + 1] : undefined;
  return value === "chrome" || value === "edge" ? value : null;
}

function shellQuote(value: string): string {
  return /^[A-Za-z0-9_./:=-]+$/u.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

function runInstallCommand(args: string[]): string {
  const client = args[0] as InstallClient | undefined;
  if (!client || !INSTALL_CLIENTS.includes(client)) {
    throw new Error(`invalid_install_target: expected one of ${INSTALL_CLIENTS.join(", ")}`);
  }
  const flags = args.slice(1);
  if (flags.some((flag) => flag !== "--dry-run" && flag !== "--force") || new Set(flags).size !== flags.length) {
    throw utilityError("invalid_install_arguments");
  }
  const dryRun = flags.includes("--dry-run");
  const force = flags.includes("--force");
  const result = runInstall({ client, dryRun, force });
  const lines: string[] = [];
  if (result.action === "manual") {
    lines.push(result.message, "", result.manualCommand ?? "");
    return lines.join("\n").trimEnd();
  }
  if (result.action === "conflict") {
    lines.push(result.message);
    return lines.join("\n");
  }
  if (dryRun && result.clientCommand) {
    lines.push(`Dry run - nothing changed. Planned: ${result.message}`, "", result.clientCommand.map(shellQuote).join(" "));
    return lines.join("\n");
  }
  if (dryRun) {
    lines.push(`Dry run - no files changed. Planned: ${result.message}`);
    if (result.path) lines.push(`Target: ${result.path}`);
    if (result.nextContent) lines.push("", "--- proposed file ---", result.nextContent.trimEnd());
    return lines.join("\n");
  }
  lines.push(result.message);
  if (result.backupPath) lines.push(`Backed up the previous file to ${result.backupPath}.`);
  lines.push(...firstUseLines(client, result.candidateVersion));
  return lines.join("\n");
}

/** Registration and a server handshake are not an agent using the tools; say which was checked and what the client may still need. */
export function firstUseLines(client: InstallClient, version?: string): string[] {
  const name = client === "codex" ? "Codex" : client === "claude-code" ? "Claude Code" : "the client";
  return [
    version ? `Checked: the server starts and lists its browser tools (version ${version}).` : "Checked: the client configuration only.",
    `Not checked: an agent using them. Start a new ${name} session (running sessions keep their old tools) and ask it to open a page with Newton Browser.`,
    ...(client === "codex" ? ["If Codex stops before any browser call, update Codex: an older release can refuse the configured model or drop the server at startup."] : []),
    ...(client === "claude-code" ? ["If Claude Code reports an expired sign-in, run `claude auth login`, then start the session again."] : []),
  ];
}

export async function collectDoctorReport(input: { directory?: string; env?: NodeJS.ProcessEnv } = {}) {
  const env = input.env ?? process.env;
  const directory = resolveConfigDirectory(input.directory ?? configDirectory(env));
  return collectEngineDoctorReport(directory, env);
}

async function collectEngineDoctorReport(directory: string, env: NodeJS.ProcessEnv) {
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  let browserErrorCode: string | null = null;
  try {
    const preference = loadBrowserPreference({ directory, env });
    const families = preference === "auto" ? ["chrome", "edge"] as const : [preference];
    if (!families.some(family => discoverBrowserExecutable({ family, ...(env.NEWTON_BROWSER_BROWSER_EXECUTABLE ? { explicitPath: env.NEWTON_BROWSER_BROWSER_EXECUTABLE } : {}), env })))
      browserErrorCode = "browser_unavailable";
  } catch (error) {
    browserErrorCode = safeUtilityCode(error, "configuration_invalid");
  }
  const ready = browserErrorCode === null;
  return {
    ok: nodeMajor >= MINIMUM_NODE_MAJOR && ready,
    ready,
    version: NEWTON_BROWSER_VERSION,
    architecture: "owned_process_private_cdp",
    checks: {
      node: { ok: nodeMajor >= MINIMUM_NODE_MAJOR, version: process.version, required: MINIMUM_NODE_RANGE },
      browser: { ok: ready, ...(browserErrorCode ? { errorCode: browserErrorCode } : {}) },
      protocol: { ok: true, supported: [MODERN_MCP_PROTOCOL_VERSION], stateless: true },
      framing: {
        ok: true,
        mode: "newline_delimited_json",
        lineBytes: MAX_MCP_LINE_BYTES,
        inFlightRequests: MAX_MCP_IN_FLIGHT_REQUESTS,
      },
    },
    nextAction: ready ? "run_doctor_live" : "run_setup",
    note: "Ready means Newton can start an isolated session; no browser process is kept alive while idle.",
  };
}

function safeUtilityCode(error: unknown, fallback: string): string {
  const value = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : error instanceof Error ? error.message : "";
  return /^[a-z][a-z0-9_]{0,79}$/u.test(value) ? value : fallback;
}

