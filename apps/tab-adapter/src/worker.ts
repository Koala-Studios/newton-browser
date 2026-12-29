import { NativeAssembly, nativePackets } from "@newton-browser/core";
import { chromeReason, TabClaims, type ClaimToken, type DebuggerApi } from "./claims.ts";
import { askNothing, framesOut, type PageScripts } from "./other-extensions.ts";
import { sessionTabs, type BrowserWindows } from "./session-tabs.ts";
import { UpdateBinding,type UpdateTabs } from './update-binding.ts';

interface NativePort {
  postMessage(value: unknown): void;
  onMessage: { addListener(fn: (value: unknown) => void): void };
  onDisconnect: { addListener(fn: () => void): void };
}
declare const chrome: {
  runtime: { connectNative(name: string): NativePort; getURL(file: string): string; reload(): void; lastError?: unknown;
    onStartup: { addListener(fn: () => void): void }; onInstalled: { addListener(fn: () => void): void };
    onMessage: { addListener(fn: (message: unknown, sender: { id?: string; url?: string }, reply: (value: unknown) => void) => boolean): void }; id: string };
  debugger: DebuggerApi & { onEvent: { addListener(fn: (source: { tabId?: number; sessionId?: string }, method: string, params: Record<string, unknown>) => void): void };
    onDetach: { addListener(fn: (source: { tabId?: number }, reason?: string) => void): void } };
  tabs: UpdateTabs & { query(query: Record<string, unknown>): Promise<{ id?: number; url?: string; title?: string }[]>;
    onActivated: { addListener(fn: () => void): void }; onUpdated: { addListener(fn: () => void): void } };
  windows: BrowserWindows;
  scripting?: PageScripts;
  webNavigation:{onCreatedNavigationTarget:{addListener(fn:(details:{tabId:number;sourceTabId:number})=>void):void}};
};

const epoch = crypto.randomUUID();
const { scripting } = chrome;
const tabs = sessionTabs(chrome.tabs, chrome.windows, scripting && (tabId => askNothing(scripting, tabId)));
const authority = new TabClaims(chrome.debugger, epoch, { tabs, ...(scripting ? { frames: framesOut(scripting) } : {}) });
const updateBinding=new UpdateBinding({ ...tabs, query: query => chrome.tabs.query(query), onUpdated: chrome.tabs.onUpdated, onRemoved: chrome.tabs.onRemoved },chrome.runtime.getURL('update.html'));
const owners = new Map<string, object>();
const ids = new Map<object, string>();
const assembly = new NativeAssembly();
let native!: NativePort;
let nativeConnected!: () => void;
let nativeFailed!: (error: Error) => void;
let nativeReady!: Promise<void>;
const post = (value: unknown) => { for (const packet of nativePackets(crypto.randomUUID(), value)) native.postMessage(packet); };
// MV3 service workers cannot use top-level await. Register listeners synchronously.
let digest = "";
const ready = (async () => {
  digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await (await fetch(chrome.runtime.getURL("worker.js"))).arrayBuffer())), byte => byte.toString(16).padStart(2, "0")).join("");
})();
void ready.catch(() => undefined);
// Chrome starts the native host when the port opens; a host that exits (killed, crashed, upgraded) is started again here
// rather than leaving the add-on unreachable. It never gives up, and tries at least every 20 seconds: Chrome ends a worker
// that did nothing for 30, and then only the person's next tab started it. A host that served a minute starts a new streak.
let reconnects = 0, servingSince = 0;
const connectHost = () => {
  nativeReady = new Promise<void>((resolve, reject) => { nativeConnected = resolve; nativeFailed = reject; });
  void nativeReady.catch(() => undefined);
  const port = chrome.runtime.connectNative(`newton.browser.${chrome.runtime.id}`);
  native = port;
  port.onMessage.addListener(raw => { if (port === native) receiveNative(raw); });
  port.onDisconnect.addListener(() => {
    if (port !== native) return;
    if (servingSince && performance.now() - servingSince >= 60_000) reconnects = 0;
    servingSince = 0;
    nativeFailed(new Error("native_connection_failed"));
    // Every connection went with the host: release their tabs, but keep taking claims for the next host's callers.
    for (const owner of owners.values()) void authority.disconnect(owner).catch(() => undefined);
    assembly.clear(); owners.clear(); ids.clear(); updaters.clear();
    setTimeout(connectHost, Math.min(20_000, 1000 * 2 ** reconnects++));
  });
  void ready.then(() => { if (port === native) post({ type: "hello", protocolMajor: 1, epoch, digest, capabilities: ["tab_claim", "scoped_cdp", "tab_inventory", "native_chunks", "dev_reload", "update_binding", "owned_popups", "create_tab", "resume_targets", "open_link"] }); });
};

const updaters = new Set<unknown>();
const receiveNative = (raw: unknown) => {
  try {
    const complete = assembly.accept(raw); if (!complete) return;
    const message = complete.value as Record<string, unknown>;
    if (message.type === "broker_ready") { servingSince = performance.now(); nativeConnected(); return; }
    const connectionId = String(message.connectionId);
    if (message.type === "open") {
      if (owners.has(connectionId) || owners.size >= 16) return;
      const owner = authority.bindPort(); owners.set(connectionId, owner); ids.set(owner, connectionId); return;
    }
    const owner = owners.get(connectionId); if (!owner) return;
    if (message.type === "close") {
      owners.delete(connectionId); ids.delete(owner); updaters.delete(owner); void authority.disconnect(owner).catch(() => undefined); return;
    }
    if (message.type !== "request") return;
    const request = message.request as Record<string, unknown>;
    const args = request.args as Record<string, unknown>;
    void (async () => {
      if (request.method === "claim") return authority.claim(owner, Number(args.tabId));
      if (request.method === 'create_tab') return authority.createTab(owner,tabs);
      if (request.method === "open_link") return openLink(owner, args.token as ClaimToken, String(args.url));
      if (request.method === "release") { await authority.release(owner, args.token as ClaimToken, args.close === true ? tabs : undefined, args.keepShown === true); return {}; }
      if (request.method === "command") return authority.command(owner, args.token as ClaimToken, String(args.method), args.params as Record<string, unknown>, args.sessionId as string | undefined);
      // A connection quiesces only its own tabs; only a connection inside a proven update may quiesce or reload the adapter.
      if (request.method === "quiesce") { if (updaters.has(owner)) await authority.quiesce(); else await authority.releaseAll(owner); return { state: "quiescent" }; }
      if (request.method === "reload") { if (!updaters.has(owner)) throw new Error("unsupported_method"); await authority.quiesce(); chrome.runtime.reload(); return {}; }
      if(request.method==='prepare_update'){const result=await updateBinding.prepare(args.ticket);updaters.add(owner);return result;}
      if(request.method==='prove_update'){const result=await updateBinding.prove(args.ticket);updaters.add(owner);return result;}
      if(request.method==='finish_update'){await updateBinding.finish(args.ticket);return {};}
      if (request.method === "inventory") {const tabs=await chrome.tabs.query({});return { incomplete:tabs.length>128,tabs:tabs.slice(0,128).map(tab=>({tabId:tab.id,url:(tab.url??'').slice(0,4096),title:(tab.title??'').slice(0,512),claimed:authority.isClaimed(tab.id??0)})) };}
      throw new Error("unsupported_method");
    })().then(result => post({ connectionId, payload: { type: "response", id: request.id, result } }))
      .catch(error => { const detail = chromeReason((error as { detail?: unknown })?.detail);
        post({ connectionId, payload: { type: "response", id: request.id, error: boundedError(error), ...(detail ? { detail } : {}) } }); })
      .catch(() => authority.disconnect(owner).catch(() => undefined));
  } catch { void authority.quiesce().catch(() => undefined); }
};
connectHost();
const onEvent = (source: { tabId?: number; sessionId?: string }, method: string, params: Record<string, unknown>): void => {
  if (!source.tabId) return;
  const destination = authority.event(source.tabId, method, params, source.sessionId); if (!destination) return;
  const connectionId = ids.get(destination.owner); if (!connectionId) return;
  post({ connectionId, payload: { type: "event", token: destination.token,
    event: { method, params, sessionId: source.sessionId ?? `tab_${source.tabId}` } } });
};
chrome.debugger.onEvent.addListener(onEvent);
// reason: Chrome's detach reason (target_closed, canceled_by_user); none when the tab itself closed.
const pageClosed=(tabId:number,reason?:string)=>{
  const destination=authority.event(tabId,'Newton.pageClosed',{});
  const connectionId=destination&&ids.get(destination.owner);
  const params=reason&&/^[a-z_]{1,40}$/.test(reason)?{reason}:{};
  if(destination&&connectionId)post({connectionId,payload:{type:'event',token:destination.token,event:{method:'Newton.pageClosed',params,sessionId:null}}});
  authority.detached(tabId);
};
chrome.debugger.onDetach.addListener((source, reason) => {
  const { tabId } = source;
  if (!tabId) return;
  // Chrome gives this reason for a closed tab, and for an open one another extension put a frame in.
  const back = reason === "target_closed" ? authority.holdAgain(tabId, frameId => { onEvent({ tabId }, "Page.frameDetached", { frameId, reason: "remove" }); }) : undefined;
  if (!back) { pageClosed(tabId, reason ?? "unknown"); return; }
  for (const sessionId of authority.routes(tabId)) onEvent({ tabId }, "Target.detachedFromTarget", { sessionId });
  void back.then(held => { if (!held) pageClosed(tabId, reason); });
});
chrome.tabs.onRemoved.addListener(tabId=>{pageClosed(tabId);authority.removed(tabId);});
const opened=(tabId:number,openerTabId:number)=>authority.claimPopup(tabId,openerTabId).then(claim=>{
    if(!claim)return;const connectionId=ids.get(claim.owner);if(!connectionId)return;
    post({connectionId,payload:{type:'event',token:claim.opener,event:{method:'Newton.pageCreated',params:{token:claim.token},sessionId:null}}});
});
chrome.webNavigation.onCreatedNavigationTarget.addListener(details=>{
  void opened(details.tabId,details.sourceTabId).catch(()=>{/* Closed, already owned or unattachable popups never grant a claim. */});
});
/** Opens the address of a link a session clicked in a tab of its own, behind the person's work. A tab the page opens itself
 * brings Chrome's window in front of whatever the person is doing, a background tab too. */
const openLink = async (owner: object, token: ClaimToken, url: string): Promise<Record<string, never>> => {
  authority.require(owner, token);
  if (!/^https?:\/\//u.test(url)) throw new Error("invalid_url");
  const tab = await tabs.create({ url, active: false, openerTabId: token.tabId });
  if (tab.id !== undefined) await opened(tab.id, token.tabId);
  return {};
};
// Chrome starts this worker only for an event it listens to. Browser launch and install start it, and so does any tab
// switch or page load, so a worker Chrome stopped (or one that gave up reconnecting and idled out) comes back with a
// fresh connection on ordinary browsing instead of waiting for a tab to open or close. The manifest stays unchanged.
chrome.runtime.onStartup.addListener(() => undefined);
chrome.runtime.onInstalled.addListener(() => undefined);
chrome.tabs.onActivated.addListener(() => undefined);
chrome.tabs.onUpdated.addListener(() => undefined);
// Setup page exposes status/reload only. It is never an alternate browser command channel.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL("setup.html"))) return false;
  if ((message as Record<string, unknown>).type === "status") { void Promise.all([ready, nativeReady]).then(() => reply({ epoch, digest, protocolMajor: 1 }), () => reply({ error: "bootstrap_failed", detail: String(chrome.runtime.lastError ?? "native_host_unavailable") })); return true; }
  if ((message as Record<string, unknown>).type === "reload") {
    void authority.quiesce().then(() => { reply({ state: "quiescent" }); chrome.runtime.reload(); }); return true;
  }
  if ((message as Record<string, unknown>).type === "quiesce") { void authority.quiesce().then(() => reply({ state: "quiescent" })); return true; }
  return false;
});
function boundedError(error: unknown): string {
  const code = error instanceof Error ? error.message : "connection_failed";
  return /^[a-z_]{1,80}$/.test(code) ? code : "connection_failed";
}
