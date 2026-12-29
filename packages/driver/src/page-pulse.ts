// Tells a wait when a page changed, from the page's own change records, so a wait looks again when there is something
// new to see instead of reading the whole page on a clock. Runs in the reading world and only watches: the observer sees
// what the page does and leaves once nothing waits.

const QUIET_AFTER_MS = 3_000;

/** Resolves with the frame's pulse as soon as it changed after `since`, or after `ms`. `since` -1 answers at once.
 * `spinMs`: how long something may have been turning and still count as work. */
export const pulseExpression = (since: number, ms: number, spinMs = 15_000): string => `(async(since,ms)=>{
  const pulse=globalThis.newtonPulse||(globalThis.newtonPulse={count:0,at:performance.now(),fresh:performance.now(),seen:new WeakMap(),roots:new WeakSet(),scanned:0,waiting:new Set(),observer:undefined,leave:0});
  // Something the page changes over and over (a clock, a slideshow) is not news: an element counts its first few changes.
  const changed=what=>{
    pulse.count++;pulse.at=performance.now();
    for(const item of Array.isArray(what)?what:[what]){const times=pulse.seen.get(item.target)||0;pulse.seen.set(item.target,times+1);if(times<3)pulse.fresh=pulse.at;}
    for(const wake of pulse.waiting)wake();
  };
  const options={subtree:true,childList:true,characterData:true,attributes:true};
  if(!pulse.observer){
    pulse.observer=new MutationObserver(changed);pulse.roots=new WeakSet();pulse.scanned=0;pulse.fresh=pulse.at=performance.now();
    pulse.listen=type=>addEventListener(type,changed,{capture:true,passive:true});
    pulse.unlisten=type=>removeEventListener(type,changed,{capture:true});
    for(const type of ['input','change','transitionend','animationend','load','resize'])pulse.listen(type);
  }
  if(!pulse.roots.has(document)){pulse.roots.add(document);pulse.observer.observe(document,options);}
  // Changes inside a shadow root are its own; new ones are looked for at most once a second.
  if(performance.now()-pulse.scanned>1000){
    pulse.scanned=performance.now();
    const scan=root=>{let left=12000;for(const element of root.querySelectorAll('*')){if(!left--)break;const shadow=element.shadowRoot;if(shadow){if(!pulse.roots.has(shadow)){pulse.roots.add(shadow);pulse.observer.observe(shadow,options);}scan(shadow);}}};
    scan(document);
  }
  clearTimeout(pulse.leave);
  if(since>=0&&pulse.count===since)await new Promise(resolve=>{const wake=()=>{pulse.waiting.delete(wake);clearTimeout(timer);resolve();};const timer=setTimeout(wake,ms);pulse.waiting.add(wake);});
  clearTimeout(pulse.leave);
  pulse.leave=setTimeout(()=>{if(pulse.waiting.size)return;pulse.observer.disconnect();pulse.observer=undefined;for(const type of ['input','change','transitionend','animationend','load','resize'])pulse.unlisten(type);},${QUIET_AFTER_MS});
  const shown=element=>{const rect=element.getBoundingClientRect();return rect.width>0&&rect.height>0&&rect.bottom>0&&rect.right>0&&rect.top<innerHeight&&rect.left<innerWidth&&(!element.checkVisibility||element.checkVisibility({opacityProperty:true,visibilityProperty:true}));};
  // A spinner turns without changing the document: something running for good in view, or marked as in progress, is work.
  // One that has run for a while already is decoration, or work long enough to ask for with keepWaiting.
  const running=()=>document.getAnimations().slice(0,200).some(item=>item.playState==='running'&&!(item.currentTime>${spinMs})&&item.effect?.target&&item.effect.getComputedTiming().endTime===Infinity&&shown(item.effect.target));
  const working=()=>[...document.querySelectorAll('[aria-busy=true],[role=progressbar],progress')].slice(0,50).some(shown);
  return {count:pulse.count,ageMs:performance.now(),quietMs:performance.now()-pulse.at,freshMs:performance.now()-pulse.fresh,loaded:document.readyState==='complete',working:working(),running:running(),small:innerWidth<60||innerHeight<60};
})(${since},${ms})`;

export type FramePulse = Readonly<{ count: number; ageMs: number; quietMs: number; freshMs: number; loaded: boolean; working: boolean; running: boolean; small: boolean }>;

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" ? value as Record<string, unknown> : {};
/** The last two labels of an address's host, near enough to tell a page's own servers from other companies'. */
function siteOf(address: unknown): string {
  try { const { hostname } = new URL(String(address)); return /^[\d.]+$|:/u.test(hostname) ? hostname : hostname.split(".").slice(-2).join("."); } catch { return ""; }
}
/** Requests a page has going, from the browser's network events. Beacons and streams that never end are not work. */
export class RequestTracker {
  private readonly open = new Map<string, { pageId: string; at: number; document: boolean; own: boolean; answered?: number }>();
  private readonly begun = new Map<string, number>();
  private readonly last = new Map<string, number>();
  private readonly routes = new Map<string, number>();
  /** Whether this route still has to be asked for its network events; true once per route. */
  claim(route: string): boolean { if (this.routes.has(route)) return false; this.routes.set(route, performance.now()); return true; }
  /** Whether the route's document, `ageMs` old, began before its requests were watched, so one still going may be unknown.
   * Past 20 s none that matters is. */
  missed(route: string, ageMs: number): boolean { return ageMs < 20_000 && performance.now() - ageMs < (this.routes.get(route) ?? Infinity); }
  /** The page went to another document: what the old one was fetching is over, though Chromium may never say so. */
  left(pageId: string): void { for (const [id, request] of this.open) if (request.pageId === pageId && !request.document) this.open.delete(id); }
  forget(route: string): void { this.routes.delete(route); }
  handle(method: string, params: Record<string, unknown>, pageId: string): void {
    const id = typeof params.requestId === "string" ? params.requestId : "";
    if (!id) return;
    if (method === "Network.requestWillBeSent") {
      if (!["Document", "Script", "Stylesheet", "XHR", "Fetch"].includes(String(params.type))) return;
      // A worker's own script: Chromium tells the page of its start and only the worker of its end. A shop's tracking runs
      // in several, so every page of it looked busy for the longest a request counts. A page's own scripts name a cause.
      if (params.type === "Script" && object(params.initiator).type === "other") return;
      if (this.open.size >= 2_000) this.open.delete(this.open.keys().next().value!);
      this.open.set(id, { pageId, at: performance.now(), document: params.type === "Document", own: siteOf(object(params.request).url) === siteOf(params.documentURL) }); this.last.set(pageId, performance.now()); this.begun.set(pageId, performance.now());
    } else if (method === "Network.responseReceived" || method === "Network.dataReceived") {
      const request = this.open.get(id);
      if (request) request.answered = performance.now();
    } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
      if (this.open.delete(id)) this.last.set(pageId, performance.now());
    }
  }
  /** How long nothing was being fetched for the page. A request open for 15 s is a stream or a long poll. One answered
   * a second ago with nothing more coming is done, whatever its page does with the answer: Chromium reports the end only
   * once the page read it, and analytics calls never do. */
  idleMs(pageId: string): number {
    const now = performance.now();
    for (const [id, request] of this.open) { if (request.pageId !== pageId) continue; if (now - (request.answered ?? now) < 1_000 && now - request.at < 15_000) return 0; this.open.delete(id); if (request.answered !== undefined) this.last.set(pageId, Math.max(this.last.get(pageId) ?? 0, request.answered)); }
    return now - (this.last.get(pageId) ?? 0);
  }
  /** What the page began to fetch at or after `at` and is still going: something from its own site, only from others
   * (analytics, mostly), or nothing. */
  openSince(pageId: string, at: number): "own" | "other" | undefined {
    const now = performance.now();
    let found: "other" | undefined;
    for (const request of this.open.values()) if (request.pageId === pageId && request.at >= at && now - (request.answered ?? now) < 1_000 && now - request.at < 15_000) { if (request.own) return "own"; found = "other"; }
    return found;
  }
  /** Whether the page began to fetch anything at or after `at`. */
  begunSince(pageId: string, at: number): boolean { return (this.begun.get(pageId) ?? -Infinity) >= at; }
  clear(): void { this.open.clear(); this.last.clear(); this.begun.clear(); this.routes.clear(); }
}
