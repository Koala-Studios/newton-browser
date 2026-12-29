import path from "node:path";

import { EngineError } from "@newton-browser/core";
import { ensureConfigDirectory, configDirectory, loadBrowserPreference, profileStoreDirectory } from "../config.ts";
import { discoverBrowserExecutable, type BrowserFamily } from "./browser-discovery.ts";
import { privateBrowserExecutable } from "./private-app.ts";
import { collectOrphanedIdentities, openProfileStore } from "./profile-store.ts";
import fs from "node:fs";
import { LoginSource } from "./login-source.ts";
import { startEgressProxy, type EgressProxy } from "./egress-proxy.ts";
import { EngineHost, ownedEngineConnection, engineConnectionFromRuntime, type ExistingPageRequest, type LoginMaintenance } from "./engine-host.ts";
import { SiteNotes } from "../site-notes.ts";
import { callLogDirectory, openCallLog } from "../call-log.ts";
import type { BrowserDisplay } from "./chromium-process.ts";
import { connectExistingTab,helperFailure,discoverExistingBrowser,discoverExistingDirectory,nativeAdvertisements,existingConnectionId } from "../existing-connection.ts";

export function createDefaultEngineHost(env: NodeJS.ProcessEnv = process.env): EngineHost {
  const directory = configDirectory(env);
  ensureConfigDirectory(directory);
  const browser = loadBrowserPreference({ directory, env });
  const store = openProfileStore(profileStoreDirectory(env, directory));
  const sourceRoot = path.join(directory, "login-sources");
  const configuredSource = env.NEWTON_BROWSER_LOGIN_SOURCE;
  const advertisement = env.NEWTON_BROWSER_NATIVE_ADVERTISEMENT;
  // A hosted deployment limits owned browsers to public internet addresses.
  if (env.NEWTON_BROWSER_EGRESS !== undefined && env.NEWTON_BROWSER_EGRESS !== "public") throw new Error("configured_egress_invalid");
  let egress: Promise<EgressProxy> | undefined;
  const proxy = async () => {
    if (env.NEWTON_BROWSER_EGRESS !== "public") return undefined;
    egress ??= startEgressProxy();
    return egress;
  };

  const connect = async (sourceId?: string, display?: BrowserDisplay) => {
    const family = resolveFamily(browser, env);
    const executable = browserOf(family, env);
    if(!executable)throw new Error('configured_browser_unavailable');
    const source = await LoginSource.open(store, sourceRoot, sourceId ?? configuredSource ?? "default", family);
    const clone = await source.clone();
    const through = await proxy();
    const connection = await ownedEngineConnection({
      ...(through ? { proxyServer: through.proxyServer } : {}),
      executablePath: privateBrowserExecutable(executable, directory),
      browserFamily: family,
      profileStore: store,
      identityId: clone.identity.id,
      ephemeralIdentity: true,
      headless: true,
      ...(display ? { display } : {}),
    });
    return { ...connection, loginSites: clone.sites, ...(through ? { whyNotLoaded: through.why } : {}) };
  };

  const connectionsDirectory=path.join(directory,'tab-adapter-native','connections');
  const connectExisting = async (input: ExistingPageRequest) => {
    const files=advertisement?[advertisement]:await nativeAdvertisements(connectionsDirectory);
    const matches=input.connectionId?files.filter(file=>existingConnectionId(file)===input.connectionId):files;
    if(input.instanceId===undefined&&!input.connectionId&&matches.length!==1)throw matches.length
      ?new EngineError('invalid_arguments',undefined,"More than one of the operator's browsers is connected; call browser.existing.discover and give the connectionId of the one they mean.")
      :Object.assign(new Error('adapter_unavailable'),{detail:await helperFailure(connectionsDirectory)??"The operator's browser is not connected: it is closed, or its tab add-on is not running."});
    if(matches.length!==1)throw new Error(matches.length?'browser_connection_required':'browser_instance_changed');
    return connectExistingTab(matches[0]!,input.tabId,input.instanceId);
  };
  // Sign-in for a shared login source runs as an ordinary session; Done publishes, anything else cancels.
  const maintenance: LoginMaintenance = { async begin(sourceId, display) {
    const family = resolveFamily(browser, env);
    const executable = browserOf(family, env);
    if(!executable)throw new Error('configured_browser_unavailable');
    const source = await LoginSource.open(store, sourceRoot, sourceId, family);
    const through = await proxy();
    const runtime = await source.beginMaintenance(privateBrowserExecutable(executable, directory), true, display, through?.proxyServer);
    return { connection: { ...engineConnectionFromRuntime(runtime), ...(through ? { whyNotLoaded: through.why } : {}) }, async finish(publish) {
      if (!publish) { await source.cancelMaintenance(runtime); return undefined; }
      return { generation: (await source.publish(runtime)).generation };
    } };
  } };
  const host = new EngineHost(connect,connectExisting,advertisement?()=>discoverExistingBrowser(advertisement):()=>discoverExistingDirectory(connectionsDirectory),maintenance);
  const calls = callLogDirectory(env, directory);
  if (calls) host.onCall = openCallLog(calls);
  const notes = env.NEWTON_BROWSER_SITE_NOTES_DIR ?? path.join(directory, "sites");
  if (path.isAbsolute(notes)) host.siteNotes = new SiteNotes(notes);
  return host;
}

/**
 * Removes session copies of the shared login that a crashed host left behind. `liveNamespaces` are
 * the PID namespaces of every host that may still be running sessions on this store; login-source
 * generations are always kept. For stores used only through login sources.
 */
export function collectOrphanedSessionCopies(env: NodeJS.ProcessEnv, liveNamespaces: readonly string[]): number {
  const directory = configDirectory(env);
  const store = openProfileStore(profileStoreDirectory(env, directory));
  const keep = new Set<string>();
  const sourceRoot = path.join(directory, "login-sources");
  for (const source of fs.existsSync(sourceRoot) ? fs.readdirSync(sourceRoot, { withFileTypes: true }) : []) {
    if (!source.isDirectory() || source.isSymbolicLink()) continue;
    for (const name of fs.readdirSync(path.join(sourceRoot, source.name))) {
      if (!name.endsWith(".json")) continue;
      try {
        const metadata = JSON.parse(fs.readFileSync(path.join(sourceRoot, source.name, name), "utf8")) as { identityId?: unknown };
        if (typeof metadata.identityId === "string") keep.add(metadata.identityId);
      } catch { /* not generation metadata */ }
    }
  }
  return collectOrphanedIdentities(store, { keep, liveNamespaces: new Set(liveNamespaces), unleasedStaleAfterMs: 30 * 60_000 });
}

const browserOf = (family: BrowserFamily, env: NodeJS.ProcessEnv) => discoverBrowserExecutable({ family, ...(env.NEWTON_BROWSER_BROWSER_EXECUTABLE ? { explicitPath: env.NEWTON_BROWSER_BROWSER_EXECUTABLE } : {}), env });
/** The browser sessions run here. */
export const installedBrowser = (env: NodeJS.ProcessEnv = process.env) => browserOf(resolveFamily(loadBrowserPreference({ directory: configDirectory(env), env }), env), env);

export function resolveFamily(preference: "auto" | BrowserFamily, env: NodeJS.ProcessEnv): BrowserFamily {
  if (preference !== "auto") return preference;
  if (env.NEWTON_BROWSER_BROWSER_EXECUTABLE) throw new Error("configured_browser_family_required");
  if (discoverBrowserExecutable({ family: "chrome", env })) return "chrome";
  if (discoverBrowserExecutable({ family: "edge", env })) return "edge";
  throw new Error("configured_browser_unavailable");
}
