import type { FramesOut } from "./other-extensions.ts";

export interface DebuggerApi {
  attach(target: { tabId: number }, version: string): Promise<void>;
  detach(target: { tabId: number }): Promise<void>;
  sendCommand(target: { tabId: number; sessionId?: string }, method: string, params: Record<string, unknown>): Promise<unknown>;
}
type Owner = object;
type FrameTree = { frame: { id: string }; childFrames?: FrameTree[] };
type HeldInput = { sessionId: string | undefined; method: string; params: Record<string, unknown> };
type Claim = { owner: Owner; tabId: number; generation: number; state: "reserved" | "attached" | "closing" | "revoking" | "quarantined";
  attachment: Promise<void>; active: Set<Promise<unknown>>; cancellations:Map<(error:Error)=>void,string|undefined>; routes: Map<string,{frameId:string}>; heldInputs: Map<string, HeldInput>;
  /** Opened for the session (a new tab, or a popup of one of its tabs) rather than an operator tab it took over. */
  created?: boolean;
  /** Its session's connection ended without closing it: it closes at this timer unless a session claims it back. */
  leaving?: ReturnType<typeof setTimeout>;
  /** The page shows a "Leave site?" (beforeunload) dialog. */
  leaveDialog?: boolean;
  /** The browser reported the debugger gone (tab closed, DevTools opened): detach is proven. */
  browserDetached?: boolean;
  /** Screenshots in flight, and the turn the next input waits for. */
  captures: Set<Promise<unknown>>; inputTurn: Promise<void>; heldTurns: number;
  /** What the session turned on in this tab, to turn on again when the tab is held again. */
  settings: Map<string, Record<string, unknown>>;
  /** Chrome let go and the tab is being held again (true once it is); `lost`: it let go meanwhile; `losses`: how often since
   * the page last answered an input; `whyLost`: commands waiting to hear why it let go. */
  back?: Promise<boolean>; lost?: boolean; losses: number; whyLost: Set<() => void>;
  /** The frames the session last heard of. One taken out while the tab was not held has to be told as gone. */
  newFrames: Set<string>;
  /** The page elements the session holds a reference to, and what each stands for: a reference ends with the hold. */
  elements: Map<string, { of: Record<string, unknown>; loss: number; now: string }>; loss: number };
/** What closing a session's own tab takes: `get` says whether a person has it in front. */
export type ClosableTabs = { remove(tabId: number): Promise<void>; get?(tabId: number): Promise<{ active?: boolean }> };
export type ClaimToken = Readonly<{ tabId: number; epoch: string; generation: number }>;
const methods = new Set([
  "Page.enable", "Page.setLifecycleEventsEnabled", "Page.getFrameTree", "Page.navigate", "Page.captureScreenshot",
  "Page.reload", "Page.getNavigationHistory", "Page.navigateToHistoryEntry", "Page.getLayoutMetrics",
  "Page.handleJavaScriptDialog", "Page.createIsolatedWorld", "Page.addScriptToEvaluateOnNewDocument", "Page.startScreencast", "Page.stopScreencast", "Overlay.enable",
  "Accessibility.getPartialAXTree", "Accessibility.enable", "Accessibility.getChildAXNodes", "Accessibility.queryAXTree", "Accessibility.getAXNodeAndAncestors",
  "Accessibility.getFullAXTree", "DOM.enable", "DOM.getDocument", "DOM.querySelector", "DOM.querySelectorAll", "DOM.describeNode", "DOM.resolveNode", "DOM.focus",
  "DOM.getFrameOwner", "DOM.pushNodesByBackendIdsToFrontend", "DOM.setFileInputFiles", "Page.setInterceptFileChooserDialog",
  "DOM.getContentQuads", "DOM.getNodeForLocation", "DOM.scrollIntoViewIfNeeded",
  "DOM.performSearch", "DOM.getSearchResults", "DOM.discardSearchResults", "DOM.getBoxModel",
  "Emulation.setDeviceMetricsOverride", "Emulation.clearDeviceMetricsOverride", "Emulation.setFocusEmulationEnabled", "Emulation.setScrollbarsHidden", "Network.enable", "Network.getResponseBody", "Runtime.evaluate", "Runtime.callFunctionOn", "Runtime.releaseObject", "Runtime.getProperties", "Runtime.releaseObjectGroup", "Runtime.enable", "Log.enable", "Runtime.runIfWaitingForDebugger", "Input.dispatchKeyEvent", "Input.dispatchMouseEvent", "Input.insertText", "Input.setInterceptDrags", "Input.dispatchDragEvent", "Target.setAutoAttach",
]);

const settings = new Set([
  "Page.enable", "DOM.enable", "DOM.getDocument", "Accessibility.enable", "Overlay.enable", "Runtime.enable", "Log.enable", "Network.enable", "Page.setLifecycleEventsEnabled",
  "Page.setInterceptFileChooserDialog", "Emulation.setDeviceMetricsOverride", "Emulation.setFocusEmulationEnabled", "Emulation.setScrollbarsHidden", "Input.setInterceptDrags", "Target.setAutoAttach",
]);
/** Given to the page before Chrome let go, which it did because of what the page did next. */
const given = new Set(["DOM.focus", "Input.dispatchMouseEvent", "Input.dispatchKeyEvent", "Input.insertText"]);
const rereadable = (method: string): boolean => settings.has(method) || /^(?:Accessibility\.|DOM\.(?:get|query|describe|resolve|push|scroll)|Page\.(?:get|capture|createIsolated)|Runtime\.(?:evaluate|callFunctionOn|getProperties|release))/u.test(method);
/** Records Chrome sends once more as the console is turned on again. */
const repeated = new Set(["Log.entryAdded", "Runtime.consoleAPICalled", "Runtime.exceptionThrown"]);

/** Browser-local authority. Owner capabilities are created by bound native connections. */
export class TabClaims {
  readonly epoch: string;
  private readonly api: DebuggerApi;
  private readonly owners = new WeakSet<Owner>();
  private readonly claims = new Map<number, Claim>();
  private nextGeneration = 1;
  private accepting = true;
  private creating=0;
  private readonly closingCreatedTabs=new Set<number>();
  /** Tabs opened for a session that Chrome detached the debugger from while they stayed open (Nov 27: three stray
   * Tailscale sign-in tabs). The claim is over, but the session's own release may still close them. */
  private readonly detachedCreated=new Map<number,{owner:Owner;generation:number}>();
  private readonly creationJobs=new Map<Promise<ClaimToken>,Owner>();
  private readonly closeLimitMs: number;
  private readonly inputHoldMs: number;
  private readonly tabs: ClosableTabs | undefined;
  private readonly leaveAfterMs: number;
  private readonly frames: FramesOut | undefined;
  /** With `tabs`, a tab opened for a session whose connection ended is closed after `leaveAfterMs`. */
  constructor(api: DebuggerApi, epoch: string, options: { closeLimitMs?: number; inputHoldMs?: number; tabs?: ClosableTabs; leaveAfterMs?: number; frames?: FramesOut } = {}) {
    this.frames = options.frames;
    this.tabs = options.tabs; this.leaveAfterMs = options.leaveAfterMs ?? LEAVE_AFTER_MS;
    this.api = api; this.epoch = epoch; this.closeLimitMs = options.closeLimitMs ?? CLOSE_LIMIT_MS; this.inputHoldMs = options.inputHoldMs ?? INPUT_HOLD_MS;
  }
  bindPort(): Owner { const owner = Object.freeze({}); this.owners.add(owner); return owner; }
  isClaimed(tabId:number):boolean{const claim=this.claims.get(tabId);return claim!==undefined&&claim.leaving===undefined||this.closingCreatedTabs.has(tabId);}
  createTab(owner:Owner,tabs:{create(properties:{url:string;active:false}):Promise<{id?:number}>;remove(tabId:number):Promise<void>}):Promise<ClaimToken>{
    const operation=this.createOwnedTab(owner,tabs);this.creationJobs.set(operation,owner);
    void operation.finally(()=>this.creationJobs.delete(operation)).catch(()=>undefined);
    return operation;
  }
  private async createOwnedTab(owner:Owner,tabs:{create(properties:{url:string;active:false}):Promise<{id?:number}>;remove(tabId:number):Promise<void>}):Promise<ClaimToken>{
    if(!this.accepting||!this.owners.has(owner))throw new Error('connection_closed');
    if(this.claims.size+this.creating+this.closingCreatedTabs.size>=32)throw new Error('claim_capacity');
    this.creating++;let reserved=true,tabId:number|undefined;
    try{
      const tab=await tabs.create({url:'about:blank',active:false});
      if(!Number.isSafeInteger(tab.id)||tab.id!<=0)throw new Error('invalid_tab');
      tabId=tab.id!;this.creating--;reserved=false;
      const token=await this.claim(owner,tabId);
      const claim=this.claims.get(tabId);if(claim?.generation===token.generation)claim.created=true;
      return token;
    }catch(error){
      // Only the tab just created by this request can be removed on failed setup.
      // An intervening owner or quarantined attachment must never be overwritten.
      if(tabId!==undefined&&!this.claims.has(tabId)){
        this.closingCreatedTabs.add(tabId);
        try{await tabs.remove(tabId);}finally{this.closingCreatedTabs.delete(tabId);}
      }
      throw error;
    }finally{if(reserved)this.creating--;}
  }
  /** Called only with opener metadata from the browser's tab-created event. A
   * model request cannot nominate an opener to gain ownership of another tab. */
  async claimPopup(tabId:number,openerTabId:number):Promise<{owner:Owner;token:ClaimToken;opener:ClaimToken}|undefined>{
    const opener=this.claims.get(openerTabId);
    if(!opener||opener.state!=='attached'||!this.owners.has(opener.owner))return;
    const openerToken={tabId:openerTabId,epoch:this.epoch,generation:opener.generation};
    const token=await this.claim(opener.owner,tabId);
    const child=this.claims.get(tabId);if(child?.generation===token.generation)child.created=true;
    // Opener revocation while debugger attachment was pending cannot transfer
    // a late popup into a session that has already released its parent.
    if(this.claims.get(openerTabId)!==opener||opener.state!=='attached'||!this.owners.has(opener.owner)){
      const child=this.claims.get(tabId);
      if(child&&child.generation===token.generation)await this.revoke(child);
      throw new Error('claim_revoked');
    }
    return {owner:opener.owner,token,opener:openerToken};
  }
  async claim(owner: Owner, tabId: number): Promise<ClaimToken> {
    if (!this.accepting || !this.owners.has(owner)) throw new Error("connection_closed");
    if (!Number.isSafeInteger(tabId) || tabId <= 0) throw new Error("invalid_tab");
    // A tab whose session lost its connection goes to the one that asks for it, still as a tab opened for a session.
    const left = this.claims.get(tabId);
    if (left?.leaving !== undefined) {
      clearTimeout(left.leaving); delete left.leaving;
      await this.revoke(left);
      if (!this.accepting || !this.owners.has(owner)) throw new Error("connection_closed");
      const token = await this.claim(owner, tabId);
      const claim = this.claims.get(tabId); if (claim?.generation === token.generation) claim.created = true;
      return token;
    }
    if (this.claims.has(tabId)||this.closingCreatedTabs.has(tabId)) throw new Error("tab_owned");
    if (this.claims.size+this.creating+this.closingCreatedTabs.size >= 32) throw new Error("claim_capacity");
    const claim: Claim = { owner, tabId, generation: this.nextGeneration++, state: "reserved", attachment: Promise.resolve(), active: new Set(), cancellations:new Map(), routes: new Map(), heldInputs: new Map(), captures: new Set(), inputTurn: Promise.resolve(), heldTurns: 0, settings: new Map(), losses: 0, whyLost: new Set(), newFrames: new Set(), elements: new Map(), loss: 0 };
    this.claims.set(tabId, claim); // Reserve synchronously before attach can yield.
    claim.attachment = this.attach(tabId);
    try { await claim.attachment; }
    catch (error) {
      if (this.claims.get(tabId) === claim && claim.state === "reserved") this.claims.delete(tabId);
      throw Object.assign(new Error("attach_failed"), { detail: chromeReason(error) });
    }
    if (claim.state !== "reserved" || this.claims.get(tabId) !== claim) throw new Error("claim_revoked");
    // A held tab renders as shown, whichever client holds it: a background tab runs no frames, so its embedded
    // cross-site frames get no input routed into them and frame-driven pages stall. Detach ends it.
    void Promise.resolve().then(() => this.api.sendCommand({ tabId }, "Emulation.setFocusEmulationEnabled", { enabled: true })).catch(() => undefined);
    claim.settings.set("Emulation.setFocusEmulationEnabled", { enabled: true });
    claim.state = "attached";
    return Object.freeze({ tabId, epoch: this.epoch, generation: claim.generation });
  }
  /** Attaches, first taking out another extension's frame where that is why Chrome refuses. */
  private async attach(tabId: number): Promise<void> {
    try { await this.api.attach({ tabId }, "1.3"); }
    catch (error) {
      if (!this.frames || !/of different extension/u.test(String((error as Error | undefined)?.message))) throw error;
      await this.frames.out(tabId);
      try { await this.api.attach({ tabId }, "1.3"); } finally { void this.frames.done(tabId); }
    }
  }
  /** Chrome let go of a tab that is still open: hold it again, without the other extension's frame that was why, and as
   * the session had it. Answers whether it is held; undefined when this end is not one to undo. */
  holdAgain(tabId: number, frameGone: (frameId: string) => void): Promise<boolean> | undefined {
    const claim = this.claims.get(tabId);
    if (!claim || !this.frames || claim.state !== "attached" || claim.leaving !== undefined) return;
    claim.lost = true;
    const back = claim.back ??= this.hold(claim, this.frames).then(async held => {
      if (held) for (const id of await this.framesGone(tabId).catch(() => [])) frameGone(id);
      return held;
    }).finally(() => { delete claim.back; });
    for (const told of claim.whyLost) told();
    claim.whyLost.clear();
    return back;
  }
  /** Chrome fails the commands in flight just before it says why it let go. */
  private async isBack(claim: Claim): Promise<boolean> {
    if (!claim.back) await within(new Promise<void>(resolve => { claim.whyLost.add(resolve); }), 500).catch(() => undefined);
    return await claim.back === true;
  }
  private async hold(claim: Claim, frames: FramesOut): Promise<boolean> {
    const { tabId } = claim, held = () => this.claims.get(tabId) === claim && claim.state === "attached";
    claim.leaveDialog = false;
    while (claim.lost) {
      // A frame that keeps coming back wins.
      if (++claim.losses > LOSSES) return false;
      claim.lost = false; claim.loss++;
      await frames.out(tabId);
      if (!held()) return false;
      try { await this.api.attach({ tabId }, "1.3"); } catch { return false; }
      if (!held()) { void this.api.detach({ tabId }).catch(() => undefined); return false; }
      await Promise.allSettled([...claim.settings].map(async ([method, params]) => this.api.sendCommand({ tabId }, method, params)));
      await frames.done(tabId);
    }
    return held();
  }
  async command(owner: Owner, token: ClaimToken, method: string, params: Record<string, unknown>, sessionId?: string): Promise<unknown> {
    const claim = this.require(owner, token);
    if (!methods.has(method)) throw new Error("unsupported_method");
    if (sessionId && !claim.routes.has(sessionId)) throw new Error("foreign_route");
    const route=sessionId?claim.routes.get(sessionId):undefined;
    if (claim.active.size >= 64) throw new Error("command_capacity");
    // Browser-level target discovery, attach and close are never forwarded from an engine.
    const key = method === "Input.dispatchKeyEvent" && typeof params.key === "string" ? params.key : undefined;
    const button = method === "Input.dispatchMouseEvent" && typeof params.button === "string" && params.button !== "none" ? params.button : undefined;
    const inputId = key || button ? JSON.stringify([sessionId ?? "", key ? "key" : "button", key ?? button]) : undefined;
    if (key && ["keyDown", "rawKeyDown"].includes(String(params.type))) {
      if (claim.heldInputs.size >= 16 && !claim.heldInputs.has(inputId!)) throw new Error("held_input_limit");
      claim.heldInputs.set(inputId!, { sessionId, method, params: { type: "keyUp", key, code: params.code, windowsVirtualKeyCode: params.windowsVirtualKeyCode, modifiers: 0 } });
    }
    if (button && params.type === "mousePressed") {
      if (claim.heldInputs.size >= 16 && !claim.heldInputs.has(inputId!)) throw new Error("held_input_limit");
      claim.heldInputs.set(inputId!, { sessionId, method, params: { type: "mouseReleased", button, x: params.x, y: params.y, buttons: 0, clickCount: params.clickCount ?? 1 } });
    }
    let cancel!:(error:Error)=>void;
    let ended=false;
    const operation=new Promise<unknown>((resolve,reject)=>{
      cancel=(error)=>{ended=true;reject(error);};claim.cancellations.set(cancel,sessionId);
      const issue=()=>{
        const send=async()=>this.api.sendCommand({tabId:claim.tabId,...(sessionId?{sessionId}:{})},method,sessionId||!claim.loss?params:await this.renewed(claim,params));
        const {back}=claim;
        void (back?back.then(send):send()).then(result=>{if(given.has(method))claim.losses=0;return result;}).catch(async error=>{
          // Refused, it never reached the page; cut off, the page had it.
          const said=String((error as Error|undefined)?.message),refused=/^(?:Debugger is not attached|Cannot access a chrome-extension)/u.test(said);
          if(sessionId||!this.frames||!refused&&!/^Detached while/u.test(said)||!await this.isBack(claim))throw error;
          if(!refused&&given.has(method))return {};
          if(!refused&&!rereadable(method))throw error;
          return send();
        }).then(resolve,reject);
      };
      if(gatedInput.has(method))this.inputTurn(claim,()=>{if(!ended)issue();});else issue();
    });
    claim.active.add(operation);
    if(method==='Page.captureScreenshot'){claim.captures.add(operation);void operation.catch(()=>undefined).finally(()=>claim.captures.delete(operation));}
    try {
      const result=await operation;
      if(claim.state!=='attached'||this.claims.get(claim.tabId)!==claim)throw new Error('connection_lost');
      if(sessionId&&claim.routes.get(sessionId)!==route)throw new Error('route_lost');
      if(!sessionId&&this.frames){
        if(method==='DOM.resolveNode'){
          const id=(result as {object?:{objectId?:unknown}}|undefined)?.object?.objectId;
          if(typeof id==='string'){claim.elements.set(id,{of:params,loss:claim.loss,now:id});if(claim.elements.size>256)claim.elements.delete(claim.elements.keys().next().value!);}
        }else if(method==='Runtime.releaseObject')claim.elements.delete(String(params.objectId));
      }
      if(!sessionId){if(settings.has(method))claim.settings.set(method,params);else if(method==='Emulation.clearDeviceMetricsOverride')claim.settings.delete('Emulation.setDeviceMetricsOverride');}
      if(inputId&&(params.type==='keyUp'||params.type==='mouseReleased'))claim.heldInputs.delete(inputId);
      return result;
    }finally{claim.active.delete(operation);claim.cancellations.delete(cancel);}
  }
  event(tabId: number, method: string, params: Record<string, unknown>, sessionId?: string): { owner: Owner; token: ClaimToken } | undefined {
    const claim = this.claims.get(tabId);
    if (claim && !sessionId) {
      if (method === "Page.javascriptDialogOpening") claim.leaveDialog = params.type === "beforeunload";
      if (method === "Page.javascriptDialogClosed") claim.leaveDialog = false;
      // Closing a tab opened for the session runs its unload handlers; nobody else can answer its "Leave site?".
      if (claim.state === "closing" && claim.leaveDialog) void this.answerLeaveDialog(claim, true);
    }
    if (!claim || claim.state !== "attached") return;
    if (claim.back && repeated.has(method)) return;
    if (!sessionId && method.startsWith("Page.") && typeof params.frameId === "string") {
      claim.newFrames.delete(params.frameId);
      // "swap": the frame lives on in a process of its own, with a session of its own.
      if (method !== "Page.frameDetached" || params.reason === "swap") claim.newFrames.add(params.frameId);
      if (claim.newFrames.size > 32) claim.newFrames.delete(claim.newFrames.values().next().value!);
    }
    // A frame left out (below) stays out: its own events and its detach never reach the session.
    if (sessionId && !claim.routes.has(sessionId)) return;
    if (method === "Target.detachedFromTarget" && typeof params.sessionId === "string" && !claim.routes.has(params.sessionId)) return;
    if (method === "Target.attachedToTarget" && typeof params.sessionId === "string") {
      if (!claim.routes.has(params.sessionId) && claim.routes.size >= 128) {
        // An ad-heavy page holds more cross-site frames than this (time.is: 178). A frame past the bound is left out
        // of the session, as the engine leaves it out of reads; the claim keeps working. Nobody drives it, so a paused
        // one runs at once.
        const route = params.sessionId;
        if (params.waitingForDebugger === true) void Promise.resolve().then(() => this.api.sendCommand({ tabId, sessionId: route }, "Runtime.runIfWaitingForDebugger", {})).catch(() => undefined);
        return;
      }
      if(!claim.routes.has(params.sessionId))claim.routes.set(params.sessionId,{frameId:String((params.targetInfo as {targetId?:unknown}|undefined)?.targetId)});
    }
    if (method === "Target.detachedFromTarget" && typeof params.sessionId === "string") {
      claim.routes.delete(params.sessionId);
      for(const [cancel,route] of claim.cancellations)if(route===params.sessionId){cancel(new Error('route_lost'));claim.cancellations.delete(cancel);}
      for(const [id,input] of claim.heldInputs)if(input.sessionId===params.sessionId)claim.heldInputs.delete(id);
    }
    return { owner: claim.owner, token: { tabId, epoch: this.epoch, generation: claim.generation } };
  }
  /** A command with the references it carries as they are in this hold. */
  private async renewed(claim: Claim, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const renew = async (id: unknown): Promise<unknown> => {
      const element = typeof id === "string" ? claim.elements.get(id) : undefined;
      if (!element) return id;
      if (element.loss !== claim.loss) {
        const { loss } = claim, fresh = await this.api.sendCommand({ tabId: claim.tabId }, "DOM.resolveNode", element.of) as { object: { objectId: string } };
        element.now = fresh.object.objectId; element.loss = loss;
      }
      return element.now;
    };
    if (params.objectId === undefined && !Array.isArray(params.arguments)) return params;
    return { ...params, ...(params.objectId === undefined ? {} : { objectId: await renew(params.objectId) }),
      ...(Array.isArray(params.arguments) ? { arguments: await Promise.all(params.arguments.map(async (item: Record<string, unknown>) => item.objectId === undefined ? item : { ...item, objectId: await renew(item.objectId) })) } : {}) };
  }
  /** Of the frames the session was last told of, those the tab no longer has. */
  private async framesGone(tabId: number): Promise<string[]> {
    const claim = this.claims.get(tabId);
    if (!claim?.newFrames.size) return [];
    const here = new Set([...claim.routes.values()].map(route => route.frameId)), note = (tree: FrameTree): void => { here.add(tree.frame.id); for (const child of tree.childFrames ?? []) note(child); };
    note((await this.api.sendCommand({ tabId }, "Page.getFrameTree", {}) as { frameTree: FrameTree }).frameTree);
    return [...claim.newFrames].filter(id => !here.has(id));
  }
  /** The frame sessions of a tab, which end when Chrome lets go of it. */
  routes(tabId: number): string[] { return [...this.claims.get(tabId)?.routes.keys() ?? []]; }
  detached(tabId: number): void {
    const claim = this.claims.get(tabId);
    if (!claim) return;
    claim.browserDetached = true;
    // DevTools or the person took the tab: it is theirs now.
    if (claim.leaving !== undefined) { clearTimeout(claim.leaving); this.claims.delete(tabId); return; }
    if (claim.created && this.detachedCreated.size < 32) this.detachedCreated.set(tabId, { owner: claim.owner, generation: claim.generation });
    // A pending revoke sees the proof and ends the claim itself.
    if (claim.state === "revoking") return;
    if (claim.state === "reserved") { void this.revoke(claim).catch(() => undefined); return; }
    // Human/DevTools detach is terminal for this claim. No automatic reattach.
    claim.state = "revoking";
    this.endCommands(claim,'connection_lost');
    claim.heldInputs.clear();this.claims.delete(tabId);
  }
  /** Releases a claim. With close, a tab opened for the session is also closed; an operator tab is only released. */
  async release(owner: Owner, token: ClaimToken, close?: ClosableTabs, keepShown = false): Promise<void> {
    // A person looking at the tab keeps it.
    if (close && keepShown && await this.shown(token.tabId, close)) close = undefined;
    const detached = this.detachedCreated.get(token.tabId);
    if (detached && detached.owner === owner && detached.generation === token.generation && token.epoch === this.epoch
      && !this.claims.has(token.tabId)) {
      this.detachedCreated.delete(token.tabId);
      // Nothing is attached any more, so no dialog can be answered: a tab that will not close stays open.
      if (close) await within(close.remove(token.tabId), this.closeLimitMs).catch(() => undefined);
      return;
    }
    const claim = this.require(owner, token);
    if (close && claim.created && await this.closeAttached(claim, close)) return;
    await this.revoke(claim);
  }
  /** Closes a tab opened for the session while still attached, so its "Leave site?" dialog is answered
   * (leave) instead of holding the tab open, and claimed, until a person answers it. A tab that does not
   * close in time is released open. */
  private async closeAttached(claim: Claim, tabs: ClosableTabs): Promise<boolean> {
    claim.state = "closing";
    this.endCommands(claim, "connection_lost");
    this.releaseHeldInputs(claim);
    if (claim.leaveDialog) await this.answerLeaveDialog(claim, true);
    // Dialog events need the page domain; the engine normally has it enabled already.
    await within(this.api.sendCommand({ tabId: claim.tabId }, "Page.enable", {}), 1000).catch(() => undefined);
    this.closingCreatedTabs.add(claim.tabId);
    try {
      await within(tabs.remove(claim.tabId), this.closeLimitMs);
      if (this.claims.get(claim.tabId) === claim) this.claims.delete(claim.tabId);
      return true;
    } catch {
      // Still open (or the close failed): release it open. revoke() takes a closing claim as it is.
      return this.claims.get(claim.tabId) !== claim;
    } finally { this.closingCreatedTabs.delete(claim.tabId); }
  }
  private async answerLeaveDialog(claim: Claim, leave: boolean): Promise<void> {
    claim.leaveDialog = false;
    try { await within(Promise.resolve().then(() => this.api.sendCommand({ tabId: claim.tabId }, "Page.handleJavaScriptDialog", { accept: leave })), 1000); }
    catch { /* the dialog closed first */ }
  }
  /** The tab itself closed: nothing is left to close for it. */
  removed(tabId: number): void { this.detachedCreated.delete(tabId); }
  async disconnect(owner: Owner): Promise<void> {
    this.owners.delete(owner);
    const { tabs } = this;
    for (const [tabId, detached] of this.detachedCreated) if (detached.owner === owner) {
      this.detachedCreated.delete(tabId);
      if (tabs && !this.claims.has(tabId)) void this.shown(tabId, tabs).then(shown => { if (!shown) return within(tabs.remove(tabId), this.closeLimitMs); }).catch(() => undefined);
    }
    // The session's process ended, or its connection broke and it may come back for its tab.
    if (tabs && this.accepting) for (const claim of this.claims.values()) {
      if (claim.owner !== owner || !claim.created || claim.state !== "attached") continue;
      claim.owner = LEAVING;
      this.endCommands(claim, "connection_lost"); this.releaseHeldInputs(claim);
      claim.leaving = setTimeout(() => { void this.leave(claim, tabs).catch(() => undefined); }, this.leaveAfterMs);
    }
    await this.releaseAll(owner);
  }
  private async leave(claim: Claim, tabs: ClosableTabs): Promise<void> {
    if (this.claims.get(claim.tabId) !== claim || claim.leaving === undefined) return;
    delete claim.leaving;
    if (!await this.shown(claim.tabId, tabs) && await this.closeAttached(claim, tabs)) return;
    await this.revoke(claim);
  }
  /** Whether the tab is the one shown in its window. Tabs opened for a session open behind, so a person went to it. */
  private async shown(tabId: number, tabs: ClosableTabs): Promise<boolean> {
    try { return (await within(Promise.resolve(tabs.get?.(tabId)), 1000))?.active === true; } catch { return false; }
  }
  /** Releases one connection's tabs and pending creations; other connections keep theirs. */
  async releaseAll(owner: Owner): Promise<void> {
    const creations=[...this.creationJobs].filter(([,creator])=>creator===owner).map(([job])=>job.catch(()=>undefined));
    const results = await Promise.allSettled([...creations.map(job=>bounded(job)),...[...this.claims.values()].filter(claim => claim.owner === owner).map(claim => this.revoke(claim))]);
    if (results.some(result => result.status === "rejected")) throw new Error("detach_failed");
  }
  async quiesce(): Promise<void> {
    this.accepting = false;
    for (const claim of this.claims.values()) if (claim.leaving !== undefined) { clearTimeout(claim.leaving); delete claim.leaving; }
    const results = await Promise.allSettled([
      ...[...this.creationJobs.keys()].map(job=>bounded(job.catch(()=>undefined))),
      ...[...this.claims.values()].map(claim=>this.revoke(claim)),
    ]);
    if (results.some(result => result.status === "rejected")) throw new Error("update_quiescence_failed");
  }
  require(owner: Owner, token: ClaimToken): Claim {
    const claim = this.claims.get(token.tabId);
    if (!this.owners.has(owner) || token.epoch !== this.epoch || !claim || claim.owner !== owner || claim.generation !== token.generation || claim.state !== "attached") throw new Error("stale_claim");
    return claim;
  }
  private async revoke(claim: Claim): Promise<void> {
    if (this.claims.get(claim.tabId) !== claim) return;
    claim.state = "revoking";
    const ended = () => { this.endCommands(claim,'connection_lost'); claim.heldInputs.clear(); if (this.claims.get(claim.tabId) === claim) this.claims.delete(claim.tabId); };
    let detaching: Promise<void> | undefined;
    try {
      await bounded(claim.attachment.catch(() => undefined));
      // A modal can withhold acknowledgements for already dispatched input. Revoke
      // admission first, issue only held releases, and use debugger detach as the
      // lifecycle barrier. Waiting for those acknowledgements before detach deadlocks.
      this.releaseHeldInputs(claim);
      // A "Leave site?" the session's navigation raised would outlive it: stay on the page, keeping its unsaved state.
      if (claim.leaveDialog && !claim.browserDetached) await this.answerLeaveDialog(claim, false);
      if (claim.browserDetached) { ended(); return; }
      detaching = Promise.resolve().then(() => this.api.detach({ tabId: claim.tabId }));
      await bounded(detaching);
      ended();
    } catch {
      if (claim.browserDetached) { ended(); return; }
      claim.state = "quarantined";
      this.endCommands(claim,'cleanup_uncertain');
      // Quarantine keeps the tab from another owner while the debugger may still be attached. It ends once
      // detach is proven: a late detach completes, a retry succeeds, or the browser reports the tab detached.
      const proven = () => { if (this.claims.get(claim.tabId) === claim && claim.state === "quarantined") ended(); };
      void detaching?.then(proven, () => undefined);
      await bounded(Promise.resolve().then(() => this.api.detach({ tabId: claim.tabId }))).then(proven, () => undefined);
      if (this.claims.get(claim.tabId) !== claim) return;
      throw new Error("detach_failed");
    }
  }
  /** Input waits for the tab's screenshots in flight, in arrival order. Chrome scales input that arrives during a
   * capture by the display's device scale factor over an emulated one, so a click there lands elsewhere. The wait
   * is bounded; a capture that never finishes does not hold input past it. */
  private inputTurn(claim: Claim, issue: () => void): void {
    if (!claim.captures.size && !claim.heldTurns) { issue(); return; }
    claim.heldTurns++;
    const turn = claim.inputTurn.then(async () => {
      const end = performance.now() + this.inputHoldMs;
      while (claim.captures.size && performance.now() < end) await within(Promise.allSettled([...claim.captures]), end - performance.now()).catch(() => undefined);
      issue();
    }).finally(() => { claim.heldTurns--; });
    claim.inputTurn = turn.catch(() => undefined);
  }
  private releaseHeldInputs(claim: Claim): void {
    const releases = [...claim.heldInputs.values()].reverse().map(input => {
      try { return this.api.sendCommand({ tabId: claim.tabId, ...(input.sessionId ? { sessionId: input.sessionId } : {}) }, input.method, input.params); }
      catch (error) { return Promise.reject(error); }
    });
    claim.heldInputs.clear();
    void Promise.allSettled(releases);
  }
  private endCommands(claim:Claim,code:string):void{
    for(const cancel of claim.cancellations.keys())cancel(new Error(code));
    claim.cancellations.clear();
  }
}
// Inside the client's 10 s command limit, with room for the release that follows a tab that will not close.
const CLOSE_LIMIT_MS = 4000;
// Long enough for a session that lost its connection to come back, short of the 30 s after which Chrome may stop an idle worker.
const LEAVE_AFTER_MS = 20_000;
// One loss for each field focused is ordinary. This many with no input answered between them is a frame that comes straight back.
const LOSSES = 8;
const LEAVING: Owner = Object.freeze({});
const INPUT_HOLD_MS = 2000;
const gatedInput = new Set(["Input.dispatchMouseEvent", "Input.dispatchKeyEvent", "Input.insertText", "Input.dispatchDragEvent"]);
async function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("close_timeout")), ms); })]); }
  finally { clearTimeout(timer); }
}
async function bounded<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("reconciliation_timeout")), 1000); })]); }
  finally { clearTimeout(timer); }
}
/** Chrome's own words for a refused attach or a detach, without any page path or query: they say why
 * (another extension's frame in the page, another debugger, a page the extension may not reach). */
export function chromeReason(value: unknown): string | undefined {
  const text = value instanceof Error ? value.message : typeof value === "string" ? value : undefined;
  if (!text) return undefined;
  return text.replace(/\b([a-z][a-z0-9+.-]*:\/\/[^/\s"']*)[^\s"']*/giu, "$1").replace(/\s+/gu, " ").trim().slice(0, 200) || undefined;
}
