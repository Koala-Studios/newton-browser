import { pulseExpression, RequestTracker, type FramePulse } from "./page-pulse.ts";
import { findExpression, keptExpression, keptShowsExpression, markExpression, type MarkedPoint } from "./capture-marks.ts";
import { HIT_CONTROL_ROLES, pressedAt, pressedMark, type Pressed, type PressedDeps } from "./pressed-control.ts";
import { ASKS_SIGN_IN, SHOWN_WORDS, SessionAccountGuard } from "./session-account.ts";
import { createHash } from "node:crypto";
import { type EngineView, ENGINE_ERRORS, EngineError, detachedDetail, readableName, signInSiteName, asObservationBudget, engineErrorCode, nameMatches, rolesFor, type EngineHostFill, type EngineSignInFill, type EngineStepFacts, type EngineControlQuery, type EngineErrorCode, type EngineObservationBudget, type EngineCapturePoint, type EngineClickAt, type EngineDragPath, type EnginePointer, type EngineDrag, type EngineInputAction, type EngineObservation, type EnginePageStamp, type EnginePostcondition, type EngineTarget, type EngineWaitFor, type SessionAccount, type ShownWords } from "@newton-browser/core";
import { CommandContext } from "./command-context.ts";
import type { EngineConnection, EngineWire } from "./connection.ts";
import { PageDirectory, type NodeBinding } from "./page-directory.ts";
import { UNLISTED_CONTROLS } from "./unlisted-controls.ts";
import { DRAWN_BOX, NOT_YET, TargetResolver, frameLeft } from "./target-resolver.ts";
import { NativeInput } from "./native-input.ts";
import { readGeometry } from './geometry-reader.ts';
import { OPEN_SHADOW_CHILDREN_FUNCTION, DOCUMENT_READ_FUNCTION, FRAME_SCOPE_FUNCTION, documentChunk, boundDocumentUtf8 } from "./document-reader.ts";
import { readAXControls, showHeld } from "./control-reader.ts";
import { readAXSnapshot, replyTooLarge } from "./ax-snapshot.ts";
import { readStructuredRecords } from './structured-reader.ts';
import {ReadonlyWorlds} from './readonly-world.ts';
import {prepareUploadFiles} from './upload-files.ts';
// The file input a button or label stands for: a label's control, else for a button-like trigger the only
// enabled file input in the nearest enclosing element (crossing open shadow roots) that has any. Returns a reason string otherwise.
const OWN_FILE_INPUT_FUNCTION="function(){const isFile=n=>n&&n.localName==='input'&&n.type==='file';const label=this.localName==='label'?this:this.closest&&this.closest('label');if(label&&isFile(label.control))return label.control.disabled?'not_found':label.control;const trigger=this.closest&&this.closest('button,label,a,[role=button],input[type=button],input[type=image],input[type=submit]');if(!trigger)return 'not_found';for(let n=trigger,depth=0;n&&depth<16;depth++){const all=n.querySelectorAll?[...n.querySelectorAll('input[type=file]')].filter(i=>!i.disabled):[];if(all.length===1)return all[0];if(all.length>1)return 'ambiguous';n=n.parentElement||(n.parentNode&&n.parentNode.host)||null;}return 'chooser';}";
// A combobox built as a wrapper (chips, a toggle and a filter input inside role=combobox) takes typed text in the one
// text field it holds, as a person's typing goes there after they click it.
const OWN_TEXT_FIELD_FUNCTION="function(){if(this.getAttribute&&this.getAttribute('role')!=='combobox')return 'not_found';const text=n=>(n.localName==='input'&&['text','search','email','url','tel','number',''].includes((n.getAttribute('type')||'').toLowerCase())||n.localName==='textarea'||n.isContentEditable&&!(n.parentElement&&n.parentElement.isContentEditable))&&!n.disabled&&n.getClientRects().length>0;const found=[...this.querySelectorAll('input,textarea,[contenteditable]')].filter(text);return found.length===1?found[0]:found.length?'ambiguous':'not_found';}";
// The text of the first cell in this element's table row that does not hold it: an icon-only row action (pause, edit)
// reads no name until its tooltip shows on hover, and its row tells it from the same icon in the other rows.
const ROW_LABEL_FUNCTION="function(){const row=this.closest&&this.closest('tr,[role=\"row\"]');if(!row)return '';for(const cell of row.children){if(cell.contains(this))continue;const text=(cell.innerText||'').replace(/\\s+/g,' ').trim();if(text)return text.slice(0,200);}return '';}";
import {resolveTextEditRange} from './text-edit-range.ts';
import {nativeSelectionCommands,EDIT_SELECTION_READ} from './native-edit-selection.ts';
import type {EngineEdit} from '@newton-browser/core';
import type {TargetResolverFacts} from './target-resolver.ts';
import type {EngineRecordShape,EngineFieldView} from '@newton-browser/core';
import { maskCapturedPng, MAX_RASTER_PIXELS, pngTileDigests, sameTilesNear, stackTileDigests, type TileDigests } from "./raster-mask.ts";
import {nativeSensitiveRegions} from './native-sensitive-regions.ts';
import type { EngineExecutor, LatestPicture } from "./session-engine.ts";
import { SessionDiagnostics, type ConsoleEntry, type DiagnosticKind } from "./session-diagnostics.ts";
import { SessionDownloads } from "./session-downloads.ts";
import { SessionLive, type EngineFrame, type EngineFrameOptions, type EngineOperatorInput, type EngineSessionEvent, type EngineWebAuthnCredential } from "./session-live.ts";


/** In the code field's own frame: the field alone, or every box of the split code input it is one box of (inputs taking
 * one character each, in document order, in the nearest ancestor holding at least `length` of them). Null for a
 * password, payment or passkey field, or anything else that is not a text-like input. Never reads a value. */
const CODE_BOXES = `function(length){
  const kind=e=>{const type=(e.getAttribute('type')||'text').toLowerCase(),ac=(e.getAttribute('autocomplete')||'').toLowerCase();
    return e.tagName==='INPUT'&&['text','tel','number','password'].includes(type)&&!/cc-|current-password|new-password|webauthn/.test(ac)&&!e.disabled&&!e.readOnly;};
  if(!kind(this))return null;
  if(this.maxLength!==1)return [this];
  let scope=this.parentElement;
  for(let depth=0;scope&&depth<6;depth++,scope=scope.parentElement){
    const boxes=[...scope.querySelectorAll('input')].filter(e=>e.maxLength===1&&kind(e)&&e.getClientRects().length);
    if(boxes.length>=length)return boxes.length===length&&boxes.includes(this)?boxes:null;
  }
  return null;
}`;
/** The code offered as a paste on the first box, for inputs that take a code only from a paste. */
const CODE_PASTE = `function(code){
  const data=new DataTransfer();data.setData('text/plain',code);
  this.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true,composed:true}));
  return true;
}`;

/** Host-only: forget one site's sign-in in an owned browser. Its cookies (the site and every subdomain) are expired, and
 * every given origin on the site, and the https origin of each host it held cookies for, loses its stored data (local
 * storage, IndexedDB, caches, service workers). Only counts come back, never a name or value. */
export async function forgetSiteOnWire(wire: EngineWire, rawSite: unknown, rawOrigins: unknown = [], pageRoute?: string): Promise<{ cookies: number; origins: number }> {
  const site = signInSiteName(rawSite);
  const onSite = (host: string) => { const name = host.replace(/^\./u, "").toLowerCase(); return name === site || name.endsWith(`.${site}`); };
  if (!Array.isArray(rawOrigins) || rawOrigins.length > 32) throw new EngineError("invalid_arguments");
  const origins = new Set<string>();
  for (const raw of rawOrigins) {
    let url: URL;
    try { url = new URL(typeof raw === "string" ? raw : ""); } catch { throw new EngineError("invalid_arguments"); }
    if (!["http:", "https:"].includes(url.protocol) || !onSite(url.hostname)) throw new EngineError("invalid_arguments");
    origins.add(url.origin);
  }
  const all = (await wire.send("Storage.getCookies", {})).cookies;
  const cookies = (Array.isArray(all) ? all : []).map(object).filter(cookie => typeof cookie.domain === "string" && typeof cookie.name === "string" && onSite(cookie.domain));
  // An expired cookie is a removed one: the browser-wide store has no delete by name.
  if (cookies.length) await wire.send("Storage.setCookies", { cookies: cookies.map(cookie => ({ name: string(cookie.name), value: "", domain: string(cookie.domain), path: string(cookie.path) || "/",
    secure: cookie.secure === true, httpOnly: cookie.httpOnly === true, expires: 1,
    ...(typeof cookie.sameSite === "string" ? { sameSite: cookie.sameSite } : {}),
    ...(cookie.partitionKey && typeof cookie.partitionKey === "object" ? { partitionKey: cookie.partitionKey } : {}) })) });
  for (const cookie of cookies) { const host = string(cookie.domain).replace(/^\./u, ""); if (origins.size < 64) origins.add(`https://${host}`); }
  // Chrome clears an origin's data only through a page's session; the browser's own answers "Internal error".
  let route = pageRoute, attached: string | undefined, created: string | undefined;
  if (!route) {
    const targets = array((await wire.send("Target.getTargets", {})).targetInfos);
    let targetId = string(targets.find(target => target.type === "page")?.targetId);
    if (!targetId) targetId = created = string((await wire.send("Target.createTarget", { url: "about:blank" })).targetId);
    route = attached = string((await wire.send("Target.attachToTarget", { targetId, flatten: true })).sessionId);
  }
  let cleared = 0;
  try {
    for (const origin of origins) if (await wire.send("Storage.clearDataForOrigin", { origin, storageTypes: "local_storage,indexeddb,cache_storage,service_workers,file_systems,websql" }, route).then(() => true, () => false)) cleared++;
  } finally {
    if (attached) await wire.send("Target.detachFromTarget", { sessionId: attached }).catch(() => undefined);
    if (created) await wire.send("Target.closeTarget", { targetId: created }).catch(() => undefined);
  }
  const left = (await wire.send("Storage.getCookies", {})).cookies;
  if ((Array.isArray(left) ? left : []).map(object).some(cookie => typeof cookie.domain === "string" && onSite(cookie.domain))) throw new EngineError("cleanup_uncertain");
  return { cookies: cookies.length, origins: cleared };
}
type RecordValue = Record<string, unknown>;
type SignInOrigin = { origin: string; local: [string, string][]; session: [string, string][]; indexedDb: RecordValue };
/** A person's sign-in read from one session for another; host-only and kept in memory. */
/** `url`: the page the person ended on (the sign-in session's selected page), opened in the session that adopts it. */
export type SignInState = { cookies: RecordValue[]; origins: SignInOrigin[]; url?: string };
/** What adoptSignIn carried into the session: cookies set, storage items written, and whether IndexedDB came across. */
export type SignInAdoption = { cookies: number; localStorageItems: number; sessionStorageItems: number; indexedDb: "copied" | "partial" | "unsupported";
  /** The address the session's page was sent to afterwards (where the person ended), or absent when it was reloaded. */
  opened?: string;
  /** Origins holding storage that could not be written: the session's page never held them, even after opening one. */
  originsLeftOut: string[] };
const OUT_OF_VIEW = "The element stays outside the visible area after scrolling it into view (a clipped or off-screen container).";
const DOCUMENT_WORK_CHARS = 262_144;
const DOCUMENT_WORK_NODES = 50_000;
const DOCUMENT_CACHE_BYTES = 512 * 1024;
const DOCUMENT_TTL_MS = 300_000;
/** An address as its page knows it: history keeps a highlight link's `:~:text=` part, the document drops it. */
const pageAddress = (value: string): string => value.replace(/:~:.*$/u, "").replace(/#$/u, "");

function object(value: unknown): RecordValue { return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {}; }
function string(value: unknown): string { return typeof value === "string" ? value : ""; }
function array(value: unknown): RecordValue[] { return Array.isArray(value) ? value.map(object) : []; }
type CaptureSpatialState = Readonly<{
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  pageX: number;
  pageY: number;
  scale: number;
  deviceScaleFactor: number;
  /** The tab's own zoom (Ctrl and +), 1 when it has none: how many device-independent pixels a CSS pixel takes. */
  zoom: number;
}>;
/** A control found again from a screenshot point: where that point on it is in the page's viewport. */
type UnlistedControl = { backendNodeId: number; name: string; role: string; checked?: boolean };
type MarkedControl = Readonly<{ x: number; y: number; moved: boolean; inView: boolean; covered?: string; node: NodeBinding }>;
type CaptureRecord = Readonly<{
  captureBeyondViewport?:boolean;
  // Taken under a screencast because the borrowed tab was hidden; its check must be too.
  observedSurface?:boolean;
  pageId: string;
  documentGeneration: number;
  clip: { x: number; y: number; width: number; height: number };
  spatial: CaptureSpatialState;
  regions: readonly { x: number; y: number; width: number; height: number }[];
  /** Read only when a click_at checks its point; most captures are never clicked. */
  tiles: () => TileDigests;
  /** Image pixels per CSS pixel: 1, or the screenshot's scale. click_at points are in image pixels. */
  scale: number;
  /** Taken of a clip the caller gave, so its points are not page points. */
  clipped: boolean;
}>;

// Names what sits over a target: the nearest dialog or form around the hit element, else the control it is, else an open
// modal dialog in view (a backdrop beside the dialog covers the page), else the element itself, as tag, id, role and a
// short label. Bounded, untrusted page content.
const DESCRIBE_COVER = `function(node){
  const modal='dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]';
  const view=node.ownerDocument&&node.ownerDocument.defaultView,shows=item=>{const r=item.getBoundingClientRect();return r.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<view.innerWidth&&r.top<view.innerHeight&&item.checkVisibility({visibilityProperty:true,opacityProperty:true});};
  const box=node.closest&&(node.closest(modal)||node.closest('a[href],button,select,input,textarea')||node.closest('form'))||view&&[...node.ownerDocument.querySelectorAll(modal)].find(shows)||node;
  const tag=String(box.localName||'element'),id=box.id?'#'+String(box.id).slice(0,40):'',role=box.getAttribute&&box.getAttribute('role');
  const label=(box.getAttribute&&(box.getAttribute('aria-label')||box.getAttribute('title'))||box.localName==='select'&&box.selectedOptions[0]&&box.selectedOptions[0].text||String(box.innerText||box.textContent||'')).replace(/\\s+/g,' ').trim().slice(0,80);
  return (tag+id+(role?'[role='+role+']':'')+(label?' "'+label+'"':'')).slice(0,160);
}`;
/** With `this` the target: whether the point (viewport x, y of the target's frame) hits it, through every shadow root it
 * is in. Returns true, the description of what covers it, or false (the point is not on it). A design-system button is
 * often an inner element whose label is slotted in from its outer host: the label text belongs to that host, so a hit
 * test reports the host, an ancestor of the target that takes the click. That hit is the target. Any other ancestor on
 * top (its own overlay or pseudo-element) still covers it. Only the top element counts: Chrome's elementsFromPoint in a
 * shadow root can list the root's own host above the content it renders (text of a block inside an inline host). */
const HIT_TARGET = `function(x,y){
  const describe=${DESCRIBE_COVER};
  const up=node=>node.assignedSlot||node.parentNode||node.host||null;
  const within=(node,target)=>{for(let depth=0;node&&depth<256;depth++){if(node===target)return true;node=up(node);}return false;};
  const ancestors=target=>{const found=new Set();for(let node=up(target),depth=0;node&&depth<256;depth++,node=up(node))found.add(node);return found;};
  const at=node=>{const range=node.ownerDocument.createRange();range.selectNodeContents(node);for(const rect of range.getClientRects())if(x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom)return true;return false;};
  const slottedHere=(ancestor,target)=>[...ancestor.childNodes].some(child=>child.assignedSlot&&within(child,target)&&at(child));
  const controls='a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=true],[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem],[role=option],[role=dialog],[role=alertdialog]';
  // A design system hides the real checkbox or radio under the one it draws: its label, or, when the real one
  // is not to be seen, a box of its own that holds no other control. A click there is a click on it.
  const drawnFor=(hit,target)=>{
    if(!(target.localName==='input'&&/^(checkbox|radio)$/.test(target.type)||/^(checkbox|radio|switch)$/.test(target.getAttribute('role')||'')))return false;
    const pressable=hit.closest(controls);
    for(const label of target.labels||[])if(within(hit,label)&&(!pressable||!within(pressable,label)))return true;
    let box=target.parentElement;
    while(box&&!within(hit,box))box=box.parentElement;
    const style=getComputedStyle(target),unseen=Number(style.opacity)===0||Number(style.zIndex)<0||style.clipPath!=='none'||style.clip!=='auto';
    return unseen&&!!box&&box!==target.ownerDocument.body&&[...box.querySelectorAll(controls)].every(item=>item===target);
  };
  let target=this;
  for(let depth=0;depth<32;depth++){
    const root=target.getRootNode(),hit=root.elementFromPoint(x,y);
    if(!hit)return false;
    if(hit!==target&&!within(hit,target)&&!(ancestors(target).has(hit)&&slottedHere(hit,target))&&!drawnFor(hit,target))return describe(hit);
    if(!root.host)return true;
    target=root.host;
  }
  return false;
}`;
/** Where a person clicks a checkbox or radio that is stacked out of sight under others: a point that shows its label. */
const LABEL_POINT = `function(){
  if(this.localName!=='input'||!/^(checkbox|radio)$/.test(this.type))return null;
  const within=(node,box)=>{for(;node;node=node.parentElement)if(node===box)return true;return false;};
  for(const label of this.labels||[])for(const rect of label.getClientRects()){
    if(rect.width<1||rect.height<1)continue;
    const x=Math.round(rect.left+rect.width/2),y=Math.round(rect.top+rect.height/2),hit=label.getRootNode().elementFromPoint(x,y);
    if(!hit||!within(hit,label))continue;
    const other=hit.closest('a[href],button,input,select,textarea,summary,[role=button],[role=link]');
    if(!other||other===this||!within(other,label))return {x,y};
  }
  return null;
}`;
/** Every IndexedDB database of the frame's origin: stores with their keys and indexes, and records whose keys and values
 * survive JSON (others are skipped and mark it partial), bounded. Runs in an isolated world. */
const READ_INDEXED_DB = `async function(){
  if(!indexedDB.databases)return {unsupported:true};
  const plain=(value,depth=0)=>{if(depth>32)return false;if(value===null||typeof value==='string'||typeof value==='boolean')return true;
    if(typeof value==='number')return Number.isFinite(value);if(Array.isArray(value))return value.every(item=>plain(item,depth+1));
    if(typeof value==='object'){const proto=Object.getPrototypeOf(value);return (proto===Object.prototype||proto===null)&&Object.values(value).every(item=>plain(item,depth+1));}return false;};
  const request=value=>new Promise((resolve,reject)=>{value.onsuccess=()=>resolve(value.result);value.onerror=()=>reject(value.error);});
  let partial=false,records=0,bytes=0;const dbs=[];
  for(const info of (await indexedDB.databases()).slice(0,32)){
    if(!info.name)continue;
    let db;
    try{db=await new Promise((resolve,reject)=>{const open=indexedDB.open(info.name);open.onupgradeneeded=()=>open.transaction.abort();open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error);});}
    catch{partial=true;continue;}
    try{
      const stores=[];
      for(const name of [...db.objectStoreNames]){
        const store=db.transaction(name,'readonly').objectStore(name);
        const indexes=[...store.indexNames].map(index=>{const item=store.index(index);return {name:index,keyPath:item.keyPath,unique:item.unique,multiEntry:item.multiEntry};});
        const values=await request(store.getAll()),keys=store.keyPath===null?await request(store.getAllKeys()):[];
        const kept=[];
        values.forEach((value,index)=>{
          const key=store.keyPath===null?keys[index]:undefined;
          if(!plain(value)||(store.keyPath===null&&!plain(key))){partial=true;return;}
          const size=JSON.stringify(value).length+(key===undefined?0:JSON.stringify(key).length);
          if(records>=10000||bytes+size>4000000){partial=true;return;}
          records++;bytes+=size;kept.push(key===undefined?{value}:{key,value});
        });
        stores.push({name,keyPath:store.keyPath,autoIncrement:store.autoIncrement,indexes,records:kept});
      }
      dbs.push({name:info.name,version:db.version,stores});
    }catch{partial=true;}finally{db.close();}
  }
  return {dbs,partial};
}`;
/** Writes databases read by READ_INDEXED_DB into the frame's origin: missing stores and indexes are created, records
 * put over what is there. Returns how many databases were written in full. */
const WRITE_INDEXED_DB = `async function(data){
  let partial=false,copied=0;
  const done=tx=>new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
  const open=(name,version,source)=>new Promise((resolve,reject)=>{const request=version===undefined?indexedDB.open(name):indexedDB.open(name,version);
    request.onupgradeneeded=()=>{const db=request.result;for(const store of source.stores){const target=db.objectStoreNames.contains(store.name)?request.transaction.objectStore(store.name)
      :db.createObjectStore(store.name,{...(store.keyPath===null?{}:{keyPath:store.keyPath}),autoIncrement:store.autoIncrement});
      for(const index of store.indexes)if(!target.indexNames.contains(index.name))target.createIndex(index.name,index.keyPath,{unique:index.unique,multiEntry:index.multiEntry});}};
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);request.onblocked=()=>reject(new Error('blocked'));});
  for(const source of data.dbs){
    let db;
    try{db=await open(source.name,source.version,source);}
    catch{try{db=await open(source.name,undefined,source);}catch{partial=true;continue;}}
    try{
      let whole=true;
      for(const store of source.stores){
        if(!db.objectStoreNames.contains(store.name)){whole=false;continue;}
        const tx=db.transaction(store.name,'readwrite'),target=tx.objectStore(store.name);
        for(const record of store.records)target.put(record.value,...(store.keyPath===null?[record.key]:[]));
        await done(tx);
      }
      if(whole)copied++;else partial=true;
    }catch{partial=true;}finally{db.close();}
  }
  return {partial,copied};
}`;
// CSS pixels around a click_at/move point that must look as captured.
const CAPTURE_POINT_RADIUS = 24;
/** How long a capture waits for its frames to list their controls. */
const MARK_MS = 400;
/** How long a control read from a screenshot may keep moving: a header or panel that slides in or out ends within it. */
const REST_MS = 1_200;
/** How long a click without waitFor waits at most for Chrome to report a navigation it started. */
const NAVIGATION_GRACE_MS = 60;
/** The words that tell a control without a name: its own, else the nearest before it (a field's label), else after it. No
 * field's value is among them. */
const NEAR_TEXT = `function(){
  const words = node => node.nodeType === 3 ? node.data : node.nodeType !== 1 || /^(?:SCRIPT|STYLE|SELECT|TEXTAREA|NOSCRIPT|TEMPLATE)$/.test(node.tagName) ? '' : node.innerText || '';
  const clean = text => text.replace(/\\s+/g, ' ').trim(), tells = text => /[\\p{L}\\p{N}]/u.test(text);
  const own = this.nodeType === 1 && !this.isContentEditable ? clean(words(this)) : '';
  if (tells(own)) return own.slice(0, 80);
  for (let node = this, depth = 0; node && depth < 6 && node !== document.body; depth++, node = node.assignedSlot || node.parentNode || node.host)
    for (const side of ['previousSibling', 'nextSibling'])
      for (let beside = node[side], count = 0; beside && count < 12; beside = beside[side], count++) {
        const text = clean(words(beside));
        if (tells(text)) return side === 'nextSibling' ? text.slice(0, 80) : text.slice(-80).trim();
      }
  return '';
}`;
/** How long an answer waits at most to learn whether an embedded frame shows. */
const FRAME_LOOK_MS = 300;
const FILE_CHOOSER_MS = 2000;
// The private pipe and the tab add-on's messages carry at most 4 MiB, and a lossless capture of a photo-heavy
// viewport is larger. Its click_at tiles are then read in bands that fit, and the image goes out as a JPEG.
const PNG_BAND_BYTES = 3 * 1024 * 1024;
/** How long an action waits for embedded frames to settle before it searches without the ones that will not. */
const SETTLE_MS = 1_500;
const TEXT_ROLES: readonly string[] = ["textbox", "searchbox", "combobox"];
/** Base64 bytes of the picture a receipt carries; a larger one goes out as a JPEG. */
const ACTION_SCREENSHOT_BYTES = 1_536 * 1024;
const JPEG_QUALITIES = [80, 60, 40] as const;
// Frames must be still this long before a screenshot proves its masks.
const FRAME_QUIET_MS = 300;
/** How long a capture waits for that on a page whose frames keep changing. */
const FRAME_CHURN_MS = 1_000;
// How long a read waits for a hidden borrowed tab to render a frame before reading what is there.
const HIDDEN_FRAME_MS = 1500;
// Shadow-root children fetched natively per read to find closed roots.
const CLOSED_CHILD_LIMIT = 256;
/** Shared reader/resolver/input vertical. Connections only route and own lifecycle. */
export class PageExecutor implements EngineExecutor {
  readonly directory: PageDirectory;
  private readonly connection: EngineConnection;
  private readonly routes = new Map<string, string>();
  private readonly routeParents = new Map<string, string>();
  // Frames seen attaching but not yet committed, with when they were first seen.
  private readonly pendingFrames = new Map<string, { seen: number; pageId: string }>();
  /** Of the pending frames, those Chrome is loading. One out of view that waits to be scrolled to loads nothing. */
  private readonly loadingFrames = new Set<string>();
  // When a frame last attached, committed or went away.
  private lastFrameChange = 0;
  // Page/frame work skipped under limits or after a child attachment failure: observations say incomplete.
  private degraded = false;
  private readonly pendingAttachments = new Set<Promise<void>>();
  private readonly actionPages=new WeakMap<CommandContext,Set<string>>();
  private readonly attachingPages = new Set<string>();
  private readonly pageAttachments = new Map<string,{controller:AbortController;route:string|undefined}>();
  // Auto-attached frame/page sessions still initializing. Chromium drops in-flight replies
  // when such a target goes away, so its detach must settle the attachment instead.
  private readonly routeAttachments = new Map<string,AbortController>();
  private unsubscribe: (() => void) | undefined;
  private fault: unknown;
  private closed = false;
  private input: NativeInput | undefined;
  /** Whether the running action has sent any key, text or pointer input. */
  private entered = false;
  /** The field last typed in, for keys sent while the page replaces it. */
  private lastField: NodeBinding | undefined;
  /** Whether the running action's element was replaced once already. */
  private replacing = false;
  private localField: NodeBinding | undefined;
  private localFileNames: readonly string[] | undefined;
  private readonly resolver: TargetResolver;
  private readonly readonlyWorlds:ReadonlyWorlds;
  private readonly live:SessionLive;
  private readonly diagnostics=new SessionDiagnostics();
  private readonly downloads: SessionDownloads;
  private readonly lifecycle = new Map<string, Set<string>>();
  /** Documents that already spent a bounded parse wait unparsed; a later read does not wait for them again. */
  private readonly stalledLoaders = new Set<string>();
  private readonly lifecycleWaiters = new Set<() => void>();
  private readonly requests = new RequestTracker();
  private readonly conditionWaiters = new Set<() => void>();
  /** Watches told that the page may have changed (DOM, frame, navigation and dialog events). */
  private readonly changeListeners = new Set<() => void>();
  private readonly domRevisions = new Map<string,number>();
  // Each committed frame's origin, for naming the frame a request came from.
  private readonly frameOrigins = new Map<string, string>();
  private account: SessionAccountGuard | undefined;
  /** How often each embedded frame was looked at for whether it shows. */
  private readonly frameLooks = new Map<string, number>();
  private readonly documents = new Map<string, { page: EnginePageStamp; participants?:EnginePageStamp[]; ownerGeneration: number; text: string; bytes: number; complete: boolean; expiresAt: number; scopeMatches?: number; scopeHidden?: boolean }>();
  private readonly captures = new Map<string, CaptureRecord>();
  private readonly pointerDocuments = new Map<string, number>();
  private readonly viewportFrames = new Map<string, Promise<void>>();
  private timezone: string | undefined;
  // Main-frame document navigations requested but not yet committed or stopped, per page.
  /** The back or forward under way, and whether the page moved within its document to that entry. */
  private historyMove: { pageId: string; url: string; arrived: boolean } | undefined;
  private readonly pendingNavigations = new Map<string, string>();
  /** Pages of our own browser drawn narrower than its window goes. */
  private readonly narrowed = new Set<string>();
  /** Pages at a phone's width: a phone draws its scrollbars over the page, so they take no width there. */
  private readonly barless = new Set<string>();
  /** Document loads started in any frame, and the last one, so a click can say it started one. */
  private navigationStarts = 0;
  /** Input messages sent. */
  private inputs = 0;
  /** Inputs that change nothing on the page by themselves: the pointer moved, a field focused, an element scrolled into view. */
  private gentle = 0;
  /** Where the last step that used the pointer left it, and whether it was put there to stay (a menu held open). */
  private pointer: { pageId: string; meant: boolean } | undefined;
  private pointing: EngineInputAction["kind"] | undefined;
  private lastInputAt = performance.now();
  /** When the running command's first step began, and the document it began on. */
  private commandFrom = 0;
  private commandDocument: EnginePageStamp | undefined;
  /** What the last command set off had not all come when its answer was due. */
  private arriving = false;
  /** The command and document whose arrival was waited for. */
  private arrivedCommand: string | undefined;
  /** The last step waited for what its caller named, and that came. */
  private awaited = false;
  /** The command pressed or filled something, whose work may take a while and show no sign of itself. */
  private pressing = false;
  /** Since the last step its caller waited so, or was shown the page. */
  private seenSince = false;
  /** What the last step named, to know the same control named again. */
  private lastTarget: string | undefined;
  private lastNavigation: { pageId: string; frameId: string; top: boolean; url?: string } | undefined;
  /** What the current act met, for its step receipt. */
  private stepFacts: { -readonly [K in keyof EngineStepFacts]: EngineStepFacts[K] } | undefined;
  private readonly captureObservations = new Set<string>();
  private documentBytes = 0;
  private nextDocumentSnapshot = 1;
  private nextCapture = 1;
  /** The newest screenshot points can be read from. */
  get latestPicture(): LatestPicture | undefined {
    const [captureId, capture] = [...this.captures].at(-1) ?? [];
    return captureId === undefined || !capture ? undefined : { captureId, pageId: capture.pageId, inView: !capture.clipped && !capture.captureBeyondViewport };
  }
  private nextDialog = 1;
  private readonly dialogWaiters = new Set<(pageId: string) => void>();
  private readonly suspendedInputs = new Set<NativeInput>();
  /** A person typed in this session, or the host filled a sign-in: what fields hold may be theirs, and reads no longer say it. */
  private personal = false;
  private readonly dialogs = new Map<string, { id: string; pageId: string; route: string; type: "alert" | "confirm" | "prompt" | "beforeunload"; message: string; /** Asked by us, in place of the browser's dialog: what leaves the page. */ leave?: () => Promise<RecordValue> }>();
  constructor(connection: EngineConnection) {
    this.connection = connection;
    this.directory = new PageDirectory(connection.epoch, connection.claimGeneration);
    this.readonlyWorlds=new ReadonlyWorlds(this.directory,connection.wire);
    this.live=new SessionLive(connection.wire,this.directory,connection.ownsBrowser===true);
    this.downloads=new SessionDownloads(connection.ownsBrowser===true?connection.downloadDirectory:undefined);
    this.resolver = new TargetResolver({
      directory: this.directory,
      send: (binding, method, params) => this.send(binding, method, params),
      pendingAttachments: () => this.pendingAttachments.size,
      // A frame that never committed stops counting after ten seconds, as it does for observe.
      pendingFrames: () => { this.prunePendingFrames(); return this.pendingFrames.size; },
      freshFrames: () => this.freshFrames(),
    });
    connection.signal.addEventListener("abort", () => { this.closed = true; this.unsubscribe?.(); }, { once: true });
  }
  async start(url?: string, options: { timeoutMs?: number; viewport?: { width: number; height: number }; timezone?: string; authenticator?: readonly EngineWebAuthnCredential[]; collect?: readonly DiagnosticKind[] } = {}): Promise<EngineObservation> {
    this.timezone = options.timezone;
    // Collection asked for at start covers the first document too: each route enables it as it attaches.
    for (const kind of options.collect ?? []) await this.diagnostics.enable(kind, []);
    if (options.authenticator) this.live.useAuthenticator(options.authenticator);
    this.unsubscribe = this.connection.wire.onEvent(event => {
      // Do not return an async handler to a transport that serializes event delivery.
      try {
        this.live.handle(event, route => this.routes.get(route));
        if (event.method.startsWith("Network.")) { const pageId = this.routes.get(event.sessionId ?? ""); if (pageId) this.requests.handle(event.method, event.params, pageId); }
        this.diagnostics.handle(event, route => this.routes.get(route), (pageId, frameId) => {
          try { if (this.directory.stamp(pageId).frameId === frameId) return null; } catch { return undefined; }
          return this.frameOrigins.get(frameId);
        });
        if (event.sessionId === null && event.method.startsWith("Browser.download")) this.downloads.handle(event);
        if (event.method === "Target.targetCreated" && (this.connection.ownsBrowser||this.connection.tracksOwnedPages)) {
          const info = object(event.params.targetInfo),pageId=string(info.targetId);
          if(info.type==='page'&&pageId&&pageId!==this.connection.rootTargetId&&!this.attachingPages.has(pageId)) {
            if(this.attachingPages.size>=31){this.degraded=true;return;}
            this.attachingPages.add(pageId);
            this.directory.addPage(pageId,string(info.openerId));
            this.live.emit({type:'page_opened',pageId,...(string(info.openerId)?{openerPageId:string(info.openerId)}:{})});
            const attachment={controller:new AbortController(),route:undefined as string|undefined};
            this.pageAttachments.set(pageId,attachment);
            const operation=(async()=>{
              const result=await this.connection.wire.send('Target.attachToTarget',{targetId:pageId,flatten:true});
              if(!this.attachingPages.has(pageId))return;
              const route=string(result.sessionId);if(!route)throw new EngineError('connection_lost');
              attachment.route=route;
              await this.attach(pageId,route,true,undefined,attachment.controller.signal);
            })();
            const job=new Promise<void>((resolve,reject)=>{
              const abort=()=>reject(new EngineError('unknown_page'));
              attachment.controller.signal.addEventListener('abort',abort,{once:true});
              void operation.then(resolve,reject).finally(()=>attachment.controller.signal.removeEventListener('abort',abort));
            });
            // A popup that cannot be attached is dropped; the session and its other pages continue.
            const settled=job.catch(()=>{if(this.attachingPages.has(pageId)){this.attachingPages.delete(pageId);this.directory.removePage(pageId);this.degraded=true;}});
            // A popup that closes during attachment cannot poison the parent
            // observation or be resurrected by a late attachment response.
            this.pendingAttachments.add(settled);
            void settled.finally(()=>{this.pendingAttachments.delete(settled);this.pageAttachments.delete(pageId);});
          }
        } else if (event.method === "Page.javascriptDialogOpening") {
          const route = event.sessionId ?? ""; const pageId = this.routes.get(route);
          const type = string(event.params.type);
          if (pageId && ["alert", "confirm", "prompt", "beforeunload"].includes(type)) {
            this.dialogs.set(route, { id: `dialog${this.nextDialog++}`, pageId, route, type: type as "alert" | "confirm" | "prompt" | "beforeunload", message: string(event.params.message).slice(0, 512) });
            this.dialogWaiters.forEach(wake => wake(pageId));
            this.wakeConditions();
          }
        } else if (event.method === "Page.javascriptDialogClosed") {
          this.dialogs.delete(event.sessionId ?? ""); this.wakeConditions();
        } else if (event.method === "Target.attachedToTarget") {
          const info = object(event.params.targetInfo); const route = string(event.params.sessionId);
          if (!event.sessionId && info.type === "page") return; // Explicit root attachment is initialized by start().
          const waiting = event.params.waitingForDebugger === true;
          const pageId = info.type === "page" ? string(info.targetId) : info.type === "iframe" ? this.routes.get(event.sessionId ?? "") : undefined;
          // A paused target the session does not drive (a worker) runs at once.
          if (waiting && route && !pageId) void this.connection.wire.send("Runtime.runIfWaitingForDebugger", {}, route).catch(() => undefined);
          if ((info.type === "page" || info.type === "iframe") && route) {
            if (pageId) {
              const controller=new AbortController();this.routeAttachments.set(route,controller);
              // Only the root page's own attachment is essential; a child frame or popup failing degrades the view.
              // A target that detached during attachment is simply gone, not a degraded view.
              const job = this.attach(pageId, route, info.type === "page", string(info.parentFrameId), controller.signal, waiting)
                .catch(error => { if (controller.signal.aborted) return; if (pageId === this.connection.rootTargetId && info.type === "page") this.fault = error; else this.degraded = true; });
              this.pendingAttachments.add(job);
              void job.finally(() => { this.pendingAttachments.delete(job); if (this.routeAttachments.get(route) === controller) this.routeAttachments.delete(route); });
            }
          }
        } else if (event.method === "Page.lifecycleEvent") {
          const loader = string(event.params.loaderId);
          if (!this.lifecycle.has(loader)) {
            if (this.lifecycle.size >= 128) this.lifecycle.delete(this.lifecycle.keys().next().value!);
            this.lifecycle.set(loader, new Set());
          }
          this.lifecycle.get(loader)!.add(string(event.params.name));
          this.lifecycleWaiters.forEach(wake => wake());
          this.wakeConditions();
        } else if (event.method === "Target.detachedFromTarget") {
          const route = string(event.params.sessionId),pageId=this.routes.get(route);
          this.routeAttachments.get(route)?.abort();this.routeAttachments.delete(route);
          if(pageId&&this.pageAttachments.get(pageId)?.route===route){this.attachingPages.delete(pageId);this.pageAttachments.get(pageId)!.controller.abort();this.directory.removePage(pageId);}
          this.directory.detachRoute(route); this.diagnostics.forgetRoute(route); this.requests.forget(route); this.routes.delete(route); this.routeParents.delete(route); this.dialogs.delete(route);
        } else if (event.method === "Page.frameAttached") {
          this.lastFrameChange = performance.now();
          this.prunePendingFrames();
          if (this.pendingFrames.size >= 128) { this.pendingFrames.delete(this.pendingFrames.keys().next().value!); this.degraded = true; }
          this.pendingFrames.set(string(event.params.frameId), { seen: performance.now(), pageId: this.routes.get(event.sessionId ?? "") ?? "" });
        } else if (event.method === "Page.frameRequestedNavigation" || event.method === "Page.frameStartedNavigating") {
          const pageId = this.routes.get(event.sessionId ?? "");
          const sameDocument = event.method === "Page.frameStartedNavigating" && /^(sameDocument|historySameDocument)$/u.test(string(event.params.navigationType));
          if (pageId && this.directory.isMain(pageId, event.params.frameId) && !sameDocument && (event.params.disposition === undefined || event.params.disposition === "currentTab")) {
            this.pendingNavigations.set(pageId, string(event.params.url).slice(0, 2048));
          }
          if (pageId && !sameDocument && (event.params.disposition === undefined || event.params.disposition === "currentTab")) {
            this.navigationStarts++; this.wakeConditions();
            this.lastNavigation = { pageId, frameId: string(event.params.frameId), top: this.directory.isMain(pageId, event.params.frameId), ...(string(event.params.url) ? { url: string(event.params.url).slice(0, 256) } : {}) };
          }
        } else if (event.method === "Page.frameStartedLoading") {
          const pageId = this.routes.get(event.sessionId ?? "");
          this.frameLoads(pageId, string(event.params.frameId));
          if (pageId) {
            // This event has no address; the request just before it, of the same frame, had.
            const frameId = string(event.params.frameId), before = this.lastNavigation;
            this.navigationStarts++; this.lastNavigation = before?.pageId === pageId && before.frameId === frameId ? before : { pageId, frameId, top: this.directory.isMain(pageId, frameId) };
            this.wakeConditions();
          }
        } else if (event.method === "Page.frameStoppedLoading") {
          const pageId = this.routes.get(event.sessionId ?? ""), frameId = string(event.params.frameId);
          // Stopped without a document (a download, an empty answer): nothing more is coming.
          if (this.loadingFrames.delete(frameId) && this.pendingFrames.has(frameId)) this.pendingFrames.set(frameId, { seen: performance.now(), pageId: pageId ?? "" });
          if (pageId && this.directory.isMain(pageId, event.params.frameId) && this.pendingNavigations.delete(pageId)) this.wakeConditions();
        } else if (event.method === "Page.frameNavigated") {
          const asked = this.dialogs.get(event.sessionId ?? "");
          if (asked?.leave && !object(event.params.frame).parentId) { this.dialogs.delete(asked.route); this.wakeConditions(); }
          this.lastFrameChange = performance.now();
          const pageId = this.routes.get(event.sessionId ?? "");
          if (pageId && !object(event.params.frame).parentId) {
            this.requests.left(pageId);
            // What the document before it still had to load is not coming: a page kept for "back" says nothing of its frames.
            for (const [frameId, pending] of this.pendingFrames) if (pending.pageId === pageId) { this.pendingFrames.delete(frameId); this.loadingFrames.delete(frameId); }
          }
          if (pageId) this.frame(pageId, object(event.params.frame), event.sessionId!);
          if (pageId && this.directory.isMain(pageId, object(event.params.frame).id)) { this.pendingNavigations.delete(pageId); if (pageId === this.connection.rootTargetId) this.degraded = false; }
          this.wakeConditions();
        } else if (event.method === "Page.frameDetached") {
          this.lastFrameChange = performance.now();
          const pageId = this.routes.get(event.sessionId ?? "");
          if (pageId) this.directory.detachFrame(pageId, string(event.params.frameId), event.sessionId!);
          if (event.params.reason === "remove") { this.pendingFrames.delete(string(event.params.frameId)); this.loadingFrames.delete(string(event.params.frameId)); }
          this.wakeConditions();
        } else if (event.method === 'Page.navigatedWithinDocument') {
          const pageId=this.routes.get(event.sessionId??'');
          if(pageId){const page=this.directory.stamp(pageId);if(page.frameId===event.params.frameId){this.directory.describe(page,{url:string(event.params.url)});if(this.historyMove?.pageId===pageId&&this.historyMove.url===pageAddress(string(event.params.url)))this.historyMove.arrived=true;}}
          this.wakeConditions();
        } else if (event.method === "Target.targetDestroyed") {
          const pageId=string(event.params.targetId),reason=string(event.params.reason);
          // A tab connection names why Chrome ended the page (target_closed, canceled_by_user); keep it for the next act.
          this.directory.removePage(pageId,/^[a-z_]{1,40}$/.test(reason)?detachedDetail(reason):undefined);this.domRevisions.delete(pageId);this.attachingPages.delete(pageId);this.pendingNavigations.delete(pageId);
          this.pageAttachments.get(pageId)?.controller.abort();
          for(const [route,owner] of this.routes)if(owner===pageId){this.directory.detachRoute(route);this.routes.delete(route);this.routeParents.delete(route);this.dialogs.delete(route);}
          this.wakeConditions();
        }
        if (event.method.startsWith("DOM.") || event.method === "Target.attachedToTarget" || event.method === "Target.detachedFromTarget") {
          if(event.method==='DOM.documentUpdated'){
            const pageId=this.routes.get(event.sessionId??'');
            if(pageId)this.domRevisions.set(pageId,(this.domRevisions.get(pageId)??0)+1);
          }
          this.wakeConditions();
        }
      } catch (error) { this.fault = error; }
    });
    if(this.connection.ownsBrowser)await this.connection.wire.send('Target.setDiscoverTargets',{discover:true});
    await this.downloads.enable((method, params) => this.connection.wire.send(method, params));
    const result = await this.connection.wire.send("Target.attachToTarget", { targetId: this.connection.rootTargetId, flatten: true });
    const route = string(result.sessionId);
    if (!route) throw new EngineError("connection_lost");
    await this.attach(this.connection.rootTargetId, route, true);
    const context = new CommandContext(options.timeoutMs ?? 30_000);
    try {
      if (options.viewport && this.connection.ownsBrowser) {
        // The launch window size includes platform chrome; set the page area exactly.
        const window = await this.connection.wire.send('Browser.getWindowForTarget', { targetId: this.connection.rootTargetId });
        if (Number.isSafeInteger(window.windowId)) await this.connection.wire.send('Browser.setContentsSize', { windowId: window.windowId, ...options.viewport });
        // Drawn that narrow before the page loads, whatever width the window itself stops at.
        if (options.viewport.width < NARROW_WINDOW) {
          this.barless.add(this.connection.rootTargetId);
          await this.connection.wire.send('Emulation.setScrollbarsHidden', { hidden: true }, route);
          this.narrowed.add(this.connection.rootTargetId);
          await this.connection.wire.send('Emulation.setDeviceMetricsOverride', { ...options.viewport, deviceScaleFactor: 0, mobile: false }, route);
        }
      }
      if (url) {
        const before = this.directory.stamp(this.connection.rootTargetId).documentGeneration;
        const navigation = await this.connection.wire.send("Page.navigate", { url }, route);
        if (navigation.errorText) throw this.notLoaded(navigation.errorText, url);
        if (navigation.loaderId) await this.waitForDocument(context, string(navigation.loaderId), this.connection.rootTargetId, before, parseDeadline(context));
        const tree = await this.connection.wire.send("Page.getFrameTree", {}, route);
        this.frameTree(this.connection.rootTargetId, object(tree.frameTree), route);
      }
      const initialPage=this.bindPage();
      try{return await this.observe(context,initialPage,8192);}
      catch(error){
        const current=this.bindPage(initialPage.pageId);
        if(!(error instanceof EngineError)||error.code!=='stale_target'||current.documentGeneration===initialPage.documentGeneration)throw error;
        // A document may commit during initial discovery. One read of the new
        // generation is safe; startup navigation is never repeated.
        return await this.observe(context,current,8192);
      }
    } catch (error) {
      if (error instanceof EngineError && error.code === "dialog_opened") return this.observe(context, this.bindPage(), 8192);
      throw error;
    } finally { context.dispose(); }
  }
  bindPage(pageId?: string): EnginePageStamp {
    if (this.closed) throw new EngineError("session_closed");
    if (this.fault) throw new EngineError("evidence_unavailable");
    return this.directory.stamp(pageId);
  }
  async pages():Promise<ReturnType<PageDirectory['inventory']>>{
    const context=new CommandContext(10_000);
    try{
      // A popup can begin attaching during the preceding observation. Listing
      // pages must await that known work instead of reporting an empty child list.
      while(this.pendingAttachments.size)await context.read(()=>Promise.all([...this.pendingAttachments]));
      if(this.closed)throw new EngineError('session_closed');
      if(this.fault)throw new EngineError('evidence_unavailable');
      return this.directory.inventory();
    }finally{context.dispose();}
  }
  takeStepFacts(): EngineStepFacts | undefined {
    const facts = this.stepFacts; this.stepFacts = undefined;
    return facts;
  }
  async act(context: CommandContext, page: EnginePageStamp, action: EngineInputAction, host?: EngineHostFill): Promise<EnginePostcondition> {
    if (host) this.personal = true;
    this.stepFacts = undefined; this.seenSince ||= this.awaited; this.awaited = false;
    if(!this.actionPages.has(context)){this.pressing=false;this.commandFrom=performance.now();this.commandDocument=page;this.watchRequests(page.pageId);}
    this.pressing ||= !LOOKS.has(action.kind); this.pointing = action.kind;
    if(!this.actionPages.has(context))this.actionPages.set(context,new Set(this.directory.inventory().map(item=>item.pageId)));
    if (this.input) throw new EngineError("queue_full");
    this.localField = undefined;
    this.localFileNames = undefined;
    const input = new NativeInput(context, {
      route: binding => this.directory.route(binding),
      send: (binding, method, params) => this.send(binding, method, params),
      release: (route, method, params) => {
        if (this.closed) throw new EngineError("session_closed");
        const operation = this.connection.wire.send(method, params, route);
        return this.dialogAware(operation, this.routes.get(route) ?? page.pageId);
      },
    });
    this.input = input;
    const dialog = action.kind === "dialog_accept" ? [...this.dialogs.values()].find(item => item.pageId === page.pageId && (action.dialogId === undefined || item.id === action.dialogId))?.type : undefined;
    const account = this.account?.before(context, () => this.directory.stamp(page.pageId), action, dialog);
    context.beforeInput = account;
    try {
      const done = await this.performReady(context, page, action, host);
      this.awaited = done.state === "met" && done.kind === "condition";
      return done;
    }
    catch (error) {
      if (error instanceof EngineError && error.code === "dialog_opened") return { state: "unknown", kind: action.kind==='set_files'?'files':action.kind==='resize'?'viewport':'visible' };
      throw error;
    } finally {
      context.beforeInput = undefined;
      try {
        // A modal can withhold an input acknowledgement until it is answered.
        // Preserve only its held releases; ordinary actions are fenced below.
        if (this.dialogOpen(page.pageId)) {
          if (input.pending) this.suspendedInputs.add(input);
        } else await input.finish();
      } finally { if (this.input === input) this.input = undefined; }
    }
  }
  /** An action's target, found before any input. A page whose embedded frames are still coming or going gets a moment to
   * settle instead of refusing the action at once; one that never settles (an ad reloading for good) is then searched
   * without those frames. Nothing was dispatched yet, so searching again repeats no input. */
  private async locate(context: CommandContext, page: EnginePageStamp, target: EngineTarget): Promise<NodeBinding> {
    const started = performance.now();
    for (;;) {
      const waited = performance.now() - started;
      try { return await this.resolver.resolve(context, page, target, undefined, waited >= SETTLE_MS); }
      catch (error) {
        // A page still loading may not have drawn the element yet.
        const early = error instanceof EngineError && error.code === "not_found" && target.kind !== "ref" && waited < SETTLE_MS && await this.loadingDocument(context, page);
        if (context.cancellation || target.kind === "ref" || (!early && !frameLeft(error))) throw error;
        // A page that moved to another document is not the one this action was meant for.
        const same = this.directory.stamp(page.pageId).documentGeneration === page.documentGeneration;
        if (!same || waited >= SETTLE_MS * 2 || context.deadline - performance.now() < 100) {
          if (error instanceof EngineError) throw error;
          throw new EngineError("search_incomplete", undefined, "Embedded frames kept being replaced during the search. Retry, or act on a ref from observe.");
        }
        await this.waitForCondition(context, context.deadline, 50);
      }
    }
  }
  private async lastFieldGone(context: CommandContext, page: EnginePageStamp): Promise<boolean> {
    const field = this.lastField;
    if (!field || field.pageId !== page.pageId) return false;
    try { this.directory.route(field); await this.resolver.inspect(context, field, { actionable: false, editable: false, allowSensitive: true }); return false; }
    catch { return !context.cancellation && this.directory.stamp(page.pageId).documentGeneration === page.documentGeneration; }
    finally { this.lastField = undefined; }
  }
  private async loadingDocument(context: CommandContext, page: EnginePageStamp): Promise<boolean> {
    const state = await context.read(() => this.send(this.directory.binding(page, 1), "Runtime.evaluate", { expression: "document.readyState", returnByValue: true, silent: true })).catch(() => undefined);
    const value = object(state?.result).value;
    return value === "loading" || value === "interactive";
  }
  /** A step waits for what it acts on: until it is on the page, usable and uncovered. Nothing is pressed or typed before,
   * so looking again repeats no input. It gives up when the page has nothing more to bring: loaded, with nothing
   * fetched, turning or new for a second, and five seconds past the last input, whose effect may be what is awaited. Ten
   * seconds past it, what is fetched alone promises nothing: some pages never stop. */
  private async performReady(context: CommandContext, page: EnginePageStamp, action: EngineInputAction, host?: EngineHostFill): Promise<EnginePostcondition> {
    const target = "target" in action && !host ? action.target : undefined, named = target !== undefined && target.kind !== "ref";
    const key = named ? JSON.stringify(target) : undefined, before = this.lastTarget;
    const seen = this.seenSince; this.seenSince = false;
    this.lastTarget = key;
    if (!target && action.kind !== "click_at" && action.kind !== "move") {
      // The last step opened a page that has not come yet: this one is for that page. Gone back from before it came, it
      // would open afterwards all the same.
      if (PAGE_STEPS.has(action.kind) && this.leaving(page.pageId)) page = await this.awaitCommittedNavigation(context, page) ?? this.directory.stamp(page.pageId);
      return this.performSettled(context, page, action, host);
    }
    // What the page says at the end of the command needs a moment of its own.
    const from = performance.now(), until = Math.min(context.deadline - 750, from + TARGET_WAIT_MS), pulses: PagePulses = { frames: new Map(), pending: new Map() };
    this.watchRequests(page.pageId);
    // The last step's page is leaving, or its work is still going and this step names the same control: that one is the old one.
    if (named) {
      if (this.pendingNavigations.has(page.pageId)) page = await this.awaitCommittedNavigation(context, page) ?? page;
      if (key === before && !seen) for (const last = Math.min(until, from + STILL_MS); this.requests.openSince(page.pageId, this.lastInputAt - 50) && performance.now() < last;) await this.waitForCondition(context, context.deadline, 50);
      page = this.directory.stamp(page.pageId);
    }
    // A pointer left on a link by an earlier click holds that link's card or menu open, over what comes next.
    let parked = this.pointer?.pageId === page.pageId && !this.pointer.meant, left = -Infinity;
    for (;;) {
      const [inputs] = context.mark(), gentle = this.gentle, looked = performance.now();
      try { return await this.performSettled(context, page, action, host); }
      catch (error) {
        const current = this.directory.stamp(page.pageId), moved = current.documentGeneration !== page.documentGeneration;
        const pressed = context.mark()[0] - inputs > this.gentle - gentle;
        if (pressed || context.cancellation || this.dialogOpen(page.pageId) || (moved ? !named : !mayCome(error))) throw error;
        if (parked && !moved && error instanceof EngineError && error.code === "target_covered") {
          parked = false; left = performance.now();
          await this.pointerAway(context, page);
        }
        const now = performance.now();
        if (now >= until || !moved && now - left >= CARD_CLOSES_MS && now - this.lastInputAt >= STILL_MS && this.stillFor(page, pulses, TARGET_STILL_MS, true, true, from - this.lastInputAt < 2 * STILL_MS)) throw error;
        page = current;
        await this.pageChange(context, page, pulses, Math.min(until, now + Math.min(500, Math.max(50, 2 * (now - looked)))), until);
      } finally {
        const waited = Math.round(performance.now() - from);
        if (waited >= 1_000 && performance.now() - looked < waited - 500) this.stepFacts = { ...this.stepFacts, waitedMs: waited };
      }
    }
  }
  /** Takes the pointer off the page, as a person's would leave it. It presses nothing and is no input a wait counts from. */
  private async pointerAway(context: CommandContext, page: EnginePageStamp): Promise<void> {
    const from = this.lastInputAt;
    await context.scroll(() => this.send(this.directory.binding(this.directory.stamp(page.pageId), 1), "Input.dispatchMouseEvent", { type: "mouseMoved", x: -1, y: -1, button: "none", clickCount: 0 }));
    this.lastInputAt = from; this.pointer = undefined;
  }
  /** Has the browser report what the page's frames fetch, from now on. */
  private watchRequests(pageId: string): void {
    for (const frame of this.directory.frames(pageId)) {
      try {
        const route = this.directory.route(this.directory.binding(frame, 1));
        if (this.requests.claim(route) && !this.diagnostics.isEnabled("network")) void this.connection.wire.send("Network.enable", { maxTotalBufferSize: 1, maxResourceBufferSize: 1 }, route).catch(() => undefined);
      } catch { /* the frame left */ }
    }
  }
  /** Some pages swap a plain field for their scripted one when it gets focus, or as their script starts. A field named by
   * role or selector is found again then, under the same name when its text role changed (searchbox to combobox); keys for
   * the focused element go to the one that took the focus. Keys and `type` add to what is there, so they are repeated only
   * before any input; a fill or clear sets the whole value, and the element that took the first one is gone. A ref names
   * one element and is never repeated. Any action whose reading of the page the browser failed before a first input
   * starts over, twice at most: a frame left, or a borrowed tab was held again, halfway through it. */
  private async performSettled(context: CommandContext, page: EnginePageStamp, action: EngineInputAction, host?: EngineHostFill): Promise<EnginePostcondition> {
    const whole = action.kind === "fill" || action.kind === "clear";
    const named = whole || action.kind === "type" || action.kind === "press" ? action.target?.kind !== "ref" : false;
    this.replacing = false;
    for (let attempt = 1; ; attempt++) {
      this.entered = false;
      const sent = context.mark();
      const target = attempt > 1 && "target" in action && action.target?.kind === "semantic" ? await this.replacementField(context, page, action.target) : undefined;
      try { return await this.performAction(context, page, target ? { ...action, target } as EngineInputAction : action, host); }
      catch (error) {
        const replaced = !(error instanceof EngineError) || error.code === "stale_target" || (attempt > 1 && error.code === "not_found");
        const unread = !(error instanceof EngineError) && attempt < 3 && !this.closed && context.since(sent) === "not_started";
        if ((!unread && (!named || !replaced || attempt >= 6 || (this.entered && !whole))) || context.cancellation
          || this.directory.stamp(page.pageId).documentGeneration !== page.documentGeneration) throw error;
        if (unread && !named) continue;
        // A field that left for good (its dialog closed) hands the focus to nobody: the keys then go to the page.
        this.replacing = !(action.kind === "press" && !action.target && attempt >= 5);
        await this.waitForCondition(context, context.deadline, 50 * attempt);
      }
    }
  }
  /** The field now holding a replaced field's name under another text role; undefined while the written role still has one. */
  private async replacementField(context: CommandContext, page: EnginePageStamp, target: Extract<EngineTarget, { kind: "semantic" }>): Promise<EngineTarget | undefined> {
    if (!TEXT_ROLES.includes(target.role)) return undefined;
    for (const role of [target.role, ...TEXT_ROLES.filter(other => other !== target.role)]) {
      try { await this.resolver.resolve(context, page, { ...target, role }); return role === target.role ? undefined : { ...target, role }; }
      catch (error) { if (context.cancellation) throw error; }
    }
    return undefined;
  }
  private async performAction(context: CommandContext, page: EnginePageStamp, action: EngineInputAction, host?: EngineHostFill): Promise<EnginePostcondition> {
    if (!this.dialogs.size) {
      for (const held of this.suspendedInputs) { await held.finish(); this.suspendedInputs.delete(held); }
    }
    if (this.suspendedInputs.size >= 32) throw new EngineError("work_limit");
    if (action.kind === "dialog_accept" || action.kind === "dialog_dismiss") {
      // Without an id, the page's one open dialog: with none open there is nothing to answer.
      const open = [...this.dialogs.values()].filter(item => item.pageId === page.pageId);
      const dialog = action.dialogId === undefined ? (open.length === 1 ? open[0] : undefined) : open.find(item => item.id === action.dialogId);
      if (!dialog) throw new EngineError("stale_target");
      if (action.promptText !== undefined && dialog.type !== "prompt") throw new EngineError("invalid_arguments");
      if (dialog.leave) { this.dialogs.delete(dialog.route); if (action.kind === "dialog_accept") await context.input(dialog.leave); }
      else await context.input(() => this.connection.wire.send("Page.handleJavaScriptDialog", { accept: action.kind === "dialog_accept", ...(action.promptText === undefined ? {} : { promptText: action.promptText }) }, dialog.route));
      // Chrome answers once it is closed, and its event may follow; a next dialog comes after that event.
      if (this.dialogs.get(dialog.route)?.id === dialog.id) this.dialogs.delete(dialog.route);
      if (!this.dialogs.size) {
        for (const held of this.suspendedInputs) { await held.finish(); this.suspendedInputs.delete(held); }
      }
      return { state: "met", kind: "visible" };
    }
    if (this.dialogOpen(page.pageId)) throw new EngineError("target_not_editable", undefined, "A page dialog (alert, confirm or prompt) is open; accept or dismiss it first.");
    if (action.kind === "press" && action.keys) this.input!.preflight(action.keys, action.text === undefined ? 1 : 2);
    if (action.kind === "sign_in_fill") return this.signInFill(context, page, action, host);
    if (action.kind === "navigate") return this.navigate(context, page, action.url);
    if (action.kind === "click_at" || action.kind === "move") return this.clickAt(context, page, action);
    if (action.kind === "close_page") return this.closePage(context, page);
    if (action.kind === "drag" && "path" in action) return this.dragPath(context, page, action);
    if (action.kind === "back" || action.kind === "forward" || action.kind === "reload") return this.history(context, page, action.kind);
    if (action.kind === "scroll" && action.at) { const at = await this.capturePoint(context, page, action.at, undefined, false); if (at.clip) this.stepFacts = { clip: at.clip }; return this.wheelAt(context, page, await this.framePoint(context, this.directory.binding(page, 1), at.x, at.y), action.x, action.y); }
    if (action.kind === "scroll") return this.scroll(context, page, action.x, action.y, action.target);
    // A wait_for is the whole command: without its own timeoutMs it may use the command's budget.
    if (action.kind === "wait_for") return this.waitFor(context, page, action.waitFor, true);
    if (action.kind === 'resize') return this.resize(context,page,action.width,action.height);
    if (action.kind === "press" && !action.target) return this.pressGlobal(context, page, action.keys, action.text);
    if (!("target" in action)) throw new EngineError("unsupported_capability");
    if (action.kind === "drag") return this.drag(context, page, action);
    let binding = await this.locate(context, page, action.target);
    if (action.kind === 'set_files') return this.setFiles(context,binding,action.files);
    const points = action.kind === "click" || action.kind === "hover" || action.kind === "check" || action.kind === "uncheck";
    if (points) await this.preparePointerDocument(context, binding);
    // Named by the option it shows, a list is meant.
    if (action.kind === "select") binding = await this.ownList(context, binding);
    const requiresEditable = action.kind === "fill" || action.kind === "type" || action.kind === "clear" || action.kind === "select" || action.kind === 'edit';
    if (requiresEditable) this.localField = this.lastField = binding;
    const initial = await this.resolver.inspect(context, binding, { editable: requiresEditable, pointer: points }).catch(async (error: unknown) => {
      if (!(error instanceof EngineError) || error.code !== "target_not_editable" || (action.kind !== "fill" && action.kind !== "type" && action.kind !== "clear")) throw error;
      const field = await this.ownElement(context, binding, OWN_TEXT_FIELD_FUNCTION).catch((fieldError: unknown) => {
        if (fieldError instanceof EngineError && fieldError.code === "ambiguous") throw new EngineError("target_not_editable", undefined, "The combobox holds more than one text field; target the one to type in.");
        if (fieldError instanceof EngineError && fieldError.code === "target_not_editable") throw error;
        throw fieldError;
      });
      binding = field; this.localField = this.lastField = field;
      return this.resolver.inspect(context, field, { editable: true });
    });
    if(action.kind==='edit')return this.edit(context,binding,initial,action);
    // A list has nothing to type: its value is one of its options.
    if (action.kind === "fill" && initial.tag === "select") return this.select(context, binding, initial, action.value);
    if (!initial.focused && requiresEditable && action.kind !== "select") {
      await context.input(() => this.send(binding, "DOM.focus", { backendNodeId: binding.backendNodeId }));
    }
    if (action.kind === "click" || action.kind === "hover") return this.click(context, binding, initial, action.waitFor, action.kind === "hover" ? undefined : action);
    if (action.kind === "check" || action.kind === "uncheck") return this.setChecked(context, binding, initial, action.kind === "check");
    if (action.kind === "press") return this.press(context, binding, action.keys, action.text);
    if (action.kind === "select") return this.select(context, binding, initial, action.value);
    if (action.kind !== "fill" && action.kind !== "type" && action.kind !== "clear") throw new EngineError("unsupported_capability");
    const focused = await this.focusedFacts(context, binding, true);
      if (action.kind === "type") {
        const previous = focused;
        if (action.value) await context.input(() => this.send(binding, "Input.insertText", { text: action.value }));
        const after = await this.resolver.inspect(context, binding);
        const expected = expectedTypedValue(previous, action.value);
        return { state: expected === undefined ? "unknown" : after.value === expected ? "met" : "not_met", kind: "value" };
      }
      if (action.kind === "clear") {
        await this.clear(binding, context);
        const after = await this.resolver.inspect(context, binding);
        return { state: after.value ? "not_met" : "met", kind: "value" };
      }
      await this.selectAll(context, binding);
      await this.focusedFacts(context, binding, true);
      if (action.value) await context.input(() => this.send(binding, "Input.insertText", { text: action.value }));
      else await this.deleteSelection(context, binding);
      const after = await this.resolver.inspect(context, binding);
      return { state: after.value === action.value ? "met" : "not_met", kind: "value" };
  }

  private async edit(context:CommandContext,binding:NodeBinding,initial:TargetResolverFacts,action:EngineEdit):Promise<EnginePostcondition>{
    if(initial.value===undefined||initial.tag==='select')throw new EngineError('target_not_editable');
    const range=resolveTextEditRange(initial.value,action);
    const commands=nativeSelectionCommands(initial.value,range.start,range.end);
    context.ensureInputCapacity(6);
    if(!initial.focused)await context.input(()=>this.send(binding,'DOM.focus',{backendNodeId:binding.backendNodeId}));
    const before=await this.focusedFacts(context,binding,true);
    if(before.value!==initial.value)throw new EngineError('stale_target');
    await this.input!.selectRange(binding,commands);
    const selected=await this.focusedFacts(context,binding,true);
    if(selected.value!==initial.value)throw new EngineError('stale_target');
    await this.onElement(context, binding, async objectId => {
      const result=await context.read(()=>this.send(binding,'Runtime.callFunctionOn',{objectId,functionDeclaration:EDIT_SELECTION_READ,arguments:[{value:initial.value}],returnByValue:true,silent:true}));
      const selection=object(object(result.result).value);
      if(selection.valid===false)throw new EngineError('stale_target');
      if(result.exceptionDetails||selection.start!==range.start||selection.end!==range.end)throw new EngineError('unsupported_structure');
    });
    // No composition or temporary replacement text exists to recover. Between
    // selection and this one mutation, cancellation leaves the field untouched.
    if(action.replacement)await context.input(()=>this.send(binding,'Input.insertText',{text:action.replacement}));
    else await this.deleteSelection(context,binding);
    const after=await this.resolver.inspect(context,binding);
    return {state:after.value===range.expected?'met':'not_met',kind:'value'};
  }

  private async setFiles(context:CommandContext,binding:NodeBinding,paths:readonly string[]):Promise<EnginePostcondition>{
    const checkFile=<T>(operation:()=>T):T=>{try{return operation();}catch(error){const code=error instanceof Error?error.message:'';throw new EngineError((ENGINE_ERRORS as readonly string[]).includes(code)?code as EngineErrorCode:'invalid_arguments');}};
    const prepared=checkFile(()=>prepareUploadFiles(paths));
    try{
      let facts=await this.resolver.inspect(context,binding,{editable:false,actionable:false});
      let chooser=false;
      // A styled upload button or label stands for its own file input: its label control, or the
      // only file input in the nearest enclosing element that has any. Sites with one hidden input
      // per picker make a page-wide selector ambiguous, while the visible button is unique.
      if(facts.tag!=='input'||facts.type!=='file'){
        const own=await this.ownFileInput(context,binding).catch((error:unknown)=>{if(error instanceof EngineError&&error.phase==='chooser')return undefined;throw error;});
        if(own){binding=own;facts=await this.resolver.inspect(context,binding,{editable:false,actionable:false});}
        // A button that makes its file input only when clicked (a media library's Upload) opens the browser's file
        // chooser: it is clicked as a person would, and the files go to the input that chooser is for.
        else{binding=await this.chooserInput(context,binding,paths.length);chooser=true;}
      }
      // Styled upload buttons commonly use a hidden native file input. The
      // explicit unique target and input type are sufficient; no focus/click is
      // fabricated and the site's file-change handling runs normally.
      if(!chooser&&(facts.tag!=='input'||facts.type!=='file'||facts.disabled||(!facts.multiple&&paths.length>1)))throw new EngineError('target_not_editable');
      checkFile(()=>prepared.assertUnchanged());
      const resolved=await context.read(()=>this.send(binding,'DOM.resolveNode',{backendNodeId:binding.backendNodeId}));
      const objectId=string(object(resolved.object).objectId);if(!objectId)throw new EngineError('stale_target');
      let names:string[],seenId='';
      try{
        // A page takes the files in its own handler, then may empty the field (as it does to refuse them) or put a fresh
        // one in its place, so what the field held is noted as the page is told of it.
        seenId=string(object((await context.read(()=>this.send(binding,'Runtime.callFunctionOn',{objectId,functionDeclaration:"function(){const seen={files:null},note=()=>{seen.files??=Array.from(this.files).map(file=>file.name.slice(0,1024));};for(const type of ['input','change'])this.addEventListener(type,note,{capture:true,once:true});return seen;}",returnByValue:false,silent:true}))).result).objectId);
        await context.input(()=>this.send(binding,'DOM.setFileInputFiles',{backendNodeId:binding.backendNodeId,files:prepared.paths}));
        checkFile(()=>prepared.assertUnchanged());
        const result=await context.read(()=>this.send(binding,'Runtime.callFunctionOn',{objectId,functionDeclaration:"function(chooser,seen){const told=seen&&seen.files,names=Array.from(this.files||[]).slice(0,9).map(file=>file.name.slice(0,1024));if(this.localName!=='input'||this.type!=='file')return null;const left=!this.isConnected&&!chooser;if(left&&!told)return null;const after=!told||!told.length?undefined:left?'replaced':!names.length?'emptied':undefined,held=left?told:names;return {count:held.length,names:held.length>8?[]:held,after};}",arguments:[{value:chooser},seenId?{objectId:seenId}:{value:null}],returnByValue:true,silent:true}));
        if(result.exceptionDetails)throw new EngineError('evidence_unavailable');
        const accepted=object(object(result.result).value);
        if(!Array.isArray(accepted.names)||!accepted.names.every(name=>typeof name==='string')||accepted.count!==accepted.names.length)throw new EngineError('evidence_unavailable');
        names=accepted.names as string[];
        if(accepted.after==='replaced'||accepted.after==='emptied')this.stepFacts={...this.stepFacts,filesGiven:{field:accepted.after}};
      }finally{for(const id of seenId?[objectId,seenId]:[objectId])void Promise.resolve().then(()=>this.send(binding,'Runtime.releaseObject',{objectId:id})).catch(()=>{});}
      this.localField=binding;this.localFileNames=[...names];
      return {state:JSON.stringify(names)===JSON.stringify(prepared.names)?'met':'not_met',kind:'files'};
    }finally{prepared.close();}
  }
  /** Click the target with the browser's file chooser held, and return the file input the chooser opened for. */
  private async chooserInput(context:CommandContext,binding:NodeBinding,count:number):Promise<NodeBinding>{
    const facts=await this.resolver.inspect(context,binding,{editable:false,pointer:true});
    const route=this.directory.route(binding);
    let opened:Record<string,unknown>|undefined,wake:(()=>void)|undefined;
    const unsubscribe=this.connection.wire.onEvent(event=>{
      if(event.method==='Page.fileChooserOpened'&&(event.sessionId??'')===route){opened=object(event.params);wake?.();}
    });
    try{
      await context.read(()=>this.send(binding,'Page.setInterceptFileChooserDialog',{enabled:true}));
      await this.preparePointerDocument(context,binding);
      await this.click(context,binding,facts,undefined,{});
      // The page opens the chooser from the click's own handler; one bounded wait covers a handler that awaits first.
      if(!opened)await context.read(()=>new Promise<void>(resolve=>{wake=resolve;setTimeout(resolve,FILE_CHOOSER_MS);}));
    }finally{
      unsubscribe();
      void this.send(binding,'Page.setInterceptFileChooserDialog',{enabled:false}).catch(()=>undefined);
    }
    if(!opened)throw new EngineError('target_not_editable',undefined,'The target is not a file input, has none of its own, and clicking it opened no file chooser.');
    if(opened.mode!=='selectMultiple'&&count>1)throw new EngineError('target_not_editable',undefined,'The file chooser it opened takes one file.');
    const frame=this.directory.frames(binding.pageId).find(item=>item.frameId===opened!.frameId);
    if(!frame||!Number.isSafeInteger(opened.backendNodeId)||Number(opened.backendNodeId)<=0)throw new EngineError('evidence_unavailable');
    return this.directory.binding(frame,Number(opened.backendNodeId));
  }
  private ownFileInput(context:CommandContext,binding:NodeBinding):Promise<NodeBinding>{return this.ownElement(context,binding,OWN_FILE_INPUT_FUNCTION);}
  /** The element a page-side function picks for the target: ambiguous or target_not_editable when it names none. */
  private async ownElement(context:CommandContext,binding:NodeBinding,functionDeclaration:string):Promise<NodeBinding>{
    const resolved=await context.read(()=>this.send(binding,'DOM.resolveNode',{backendNodeId:binding.backendNodeId}));
    const objectId=string(object(resolved.object).objectId);if(!objectId)throw new EngineError('stale_target');
    let inputId='';
    try{
      const result=await context.read(()=>this.send(binding,'Runtime.callFunctionOn',{objectId,functionDeclaration,returnByValue:false,silent:true}));
      if(result.exceptionDetails)throw new EngineError('evidence_unavailable');
      const found=object(result.result);
      // 'chooser': an upload button with no file input of its own yet; it makes one when clicked.
      if(found.type==='string')throw new EngineError(found.value==='ambiguous'?'ambiguous':'target_not_editable',found.value==='chooser'?'chooser':undefined);
      inputId=string(found.objectId);if(!inputId)throw new EngineError('target_not_editable');
      const node=object(object(await context.read(()=>this.send(binding,'DOM.describeNode',{objectId:inputId}))).node);
      if(!Number.isSafeInteger(node.backendNodeId)||Number(node.backendNodeId)<=0)throw new EngineError('evidence_unavailable');
      return Object.freeze({...binding,backendNodeId:Number(node.backendNodeId)});
    }finally{for(const id of [objectId,inputId])if(id)void Promise.resolve().then(()=>this.send(binding,'Runtime.releaseObject',{objectId:id})).catch(()=>{});}
  }
  private async resize(context:CommandContext,page:EnginePageStamp,width:number,height:number):Promise<EnginePostcondition>{
    const root=this.directory.binding(page,1),phone=width<NARROW_WINDOW;
    if(phone!==this.barless.has(page.pageId)){
      // An add-on from before this refuses it: the page is then as wide as its scrollbar leaves it, as it was.
      await context.input(()=>this.send(root,'Emulation.setScrollbarsHidden',{hidden:phone}).catch(error=>{if(this.connection.ownsBrowser)throw error;}));
      if(phone)this.barless.add(page.pageId);else this.barless.delete(page.pageId);
    }
    if(!this.connection.ownsBrowser)return this.emulateWidth(context,page,root,width,height);
    const window=await context.read(()=>this.connection.wire.send('Browser.getWindowForTarget',{targetId:page.pageId}));
    if(!Number.isSafeInteger(window.windowId))throw new EngineError('unsupported_capability');
    this.directory.route(root);
    if(this.narrowed.delete(page.pageId))await context.input(()=>this.send(root,'Emulation.clearDeviceMetricsOverride',{}));
    await context.input(()=>this.dialogAware(this.connection.wire.send('Browser.setContentsSize',{windowId:window.windowId,width,height}),page.pageId));
    const asked=performance.now();
    // Real window sizing, with observed renderer dimensions; never device emulation.
    for(;;){
      const current=this.directory.binding(this.directory.stamp(page.pageId),1);
      const metrics=await context.read(()=>this.send(current,'Page.getLayoutMetrics',{}));
      const viewport=object(metrics.cssLayoutViewport);
      // A classic scrollbar (Linux, Windows) takes its width out of the layout viewport: 390 wide reads as 380.
      if(fitsViewport(viewport.clientWidth,width)&&fitsViewport(viewport.clientHeight,height))return {state:'met',kind:'viewport'};
      // A Chrome window has a narrowest width (500 on macOS), so a phone's is drawn as in the operator's own tab.
      if(width<NARROW_WINDOW&&Number(viewport.clientWidth)>width&&performance.now()-asked>200){
        this.narrowed.add(page.pageId);
        return this.emulateWidth(context,page,current,width,height);
      }
      await this.waitForCondition(context,context.deadline,width<NARROW_WINDOW?50:undefined);
    }
  }
  // The operator's own window is never resized: the tab renders at the requested size through
  // device metrics, which Chrome drops when the tab is released.
  private async emulateWidth(context:CommandContext,page:EnginePageStamp,root:NodeBinding,width:number,height:number):Promise<EnginePostcondition>{
    await context.input(()=>this.dialogAware(this.send(root,'Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:0,mobile:false}),page.pageId));
    for(;;){
      const current=this.directory.binding(this.directory.stamp(page.pageId),1);
      const viewport=object((await context.read(()=>this.send(current,'Page.getLayoutMetrics',{}))).cssLayoutViewport);
      // A classic scrollbar takes its width out of the layout viewport.
      if(fitsViewport(viewport.clientWidth,width))return {state:'met',kind:'viewport'};
      await this.waitForCondition(context,context.deadline);
    }
  }
  private async click(context: CommandContext, binding: NodeBinding, facts: Awaited<ReturnType<TargetResolver["inspect"]>>, waitFor?: EngineWaitFor, press?: EnginePointer): Promise<EnginePostcondition> {
    const point = await this.pointAt(context, binding, facts, press);
    const starts = this.navigationStarts; this.lastNavigation = undefined;
    if (press) {
      await this.clicking(context, binding, () => this.input!.click(binding, point.x, point.y, press, point.verify));
      if (facts.tag === "select" && (press.button ?? "left") === "left") this.stepFacts = { ...this.stepFacts, list: "Its options open outside the page, where no picture shows them. Choose one with {\"kind\":\"select\",\"target\",\"value\"}, by its label." };
      if (!waitFor) await this.noteNavigation(context, binding, starts);
    }
    if (waitFor) return this.waitFor(context, { pageId: binding.pageId, frameId: binding.frameId, documentGeneration: binding.documentGeneration }, waitFor);
    return { state: "not_requested" };
  }
  /** Moves the pointer onto the element and checks it is what the point hits. An element the page shifted meanwhile (late
   * content above it) is measured again before anything is pressed; one that stayed put and is covered is refused at once. */
  private async pointAt(context: CommandContext, binding: NodeBinding, facts: TargetResolverFacts, press?: EnginePointer): Promise<{ x: number; y: number; verify: () => Promise<void> }> {
    for (let attempt = 1; ; attempt++) {
      try { return await this.pointOnce(context, binding, facts, press); }
      catch (error) {
        if (attempt >= 5 || !(error instanceof EngineError) || (error.code !== "target_covered" && error.code !== "target_moved")) throw error;
        const before = facts.bbox;
        facts = await this.resolver.inspect(context, binding, { editable: false, pointer: true });
        const after = facts.bbox;
        if (error.code === "target_covered" && before && after && (["x", "y", "width", "height"] as const).every(key => Math.abs(before[key] - after[key]) < 1)) throw error;
        if (attempt > 1) await this.waitForCondition(context, context.deadline, 50 * attempt);
      }
    }
  }
  private async pointOnce(context: CommandContext, binding: NodeBinding, facts: TargetResolverFacts, press?: EnginePointer): Promise<{ x: number; y: number; verify: () => Promise<void> }> {
    context.ensureInputCapacity(1 + (press ? (press.clickCount ?? 1) * 2 : 0));
    if (facts.pointerInView === false) {
      await context.scroll(() => this.send(binding,"DOM.scrollIntoViewIfNeeded",{backendNodeId:binding.backendNodeId}));
      facts = await this.resolver.inspect(context,binding,{editable:false,pointer:true});
      if (!facts.pointerInView) throw new EngineError("target_not_editable", NOT_YET, OUT_OF_VIEW);
    }
    const box = facts.line ?? facts.bbox;
    if (!box || box.width <= 0 || box.height <= 0) throw new EngineError("target_not_editable", NOT_YET, "The element has no size to point at.");
    // A drawn box's middle may be off screen; pointerPoint checks the part that shows is what gets hit.
    let aim = () => this.pointerPoint(context, binding);
    if (!facts.drawn) try { await this.verifyHit(context, binding, box.x + box.width / 2, box.y + box.height / 2); }
    catch (error) {
      const label = (error as EngineError).code === "target_covered" && (press?.button ?? "left") === "left" ? await this.labelPoint(context, binding) : undefined;
      if (!label) throw error;
      aim = async () => { const point = await this.labelPoint(context, binding); if (!point) throw new EngineError("target_moved"); return point; };
    }
    const { x, y } = await aim();
    await context.input(() => this.send(binding, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", clickCount: 0 }));
    const verify = async () => { const current = await aim(); if (current.x !== x || current.y !== y) throw new EngineError("target_moved", undefined, "The element moved while the pointer went to it; retry once it settles."); };
    if (press) await verify();
    return { x, y, verify };
  }

  private labelPoint(context: CommandContext, binding: NodeBinding): Promise<{ x: number; y: number } | undefined> {
    return this.onElement(context, binding, async objectId => {
      const point = object(object((await context.read(() => this.send(binding, "Runtime.callFunctionOn", { objectId, functionDeclaration: LABEL_POINT, returnByValue: true, silent: true }))).result).value);
      return finiteNumber(point.x) && finiteNumber(point.y) ? { x: point.x, y: point.y } : undefined;
    });
  }
  /** Clicks only a control not already in the wanted state, then reads the state back. */
  private async setChecked(context: CommandContext, binding: NodeBinding, facts: Awaited<ReturnType<TargetResolver["inspect"]>>, wanted: boolean): Promise<EnginePostcondition> {
    if (!facts.checkable) throw new EngineError("target_not_editable", undefined, "The element is not a checkbox, radio or switch; click it instead.");
    if (facts.checked !== wanted) await this.click(context, binding, facts, undefined, {});
    const until = Math.min(performance.now() + 1_000, context.deadline);
    for (;;) {
      const current = await this.resolver.inspect(context, binding, { editable: false, actionable: false });
      if (current.checked === wanted) return { state: "met", kind: "value" };
      if (performance.now() >= until) return { state: "not_met", kind: "value" };
      await this.waitForCondition(context, context.deadline, 50);
    }
  }
  private async press(context: CommandContext, binding: NodeBinding, keys: readonly string[] | undefined, text: string | undefined, anyFocus = false): Promise<EnginePostcondition> {
    // Text-only insertion has the same useful next state as type/fill. Chords can
    // submit, move focus or open controls, so keep broader feedback for those.
    if(text!==undefined&&!keys?.length)this.localField=binding;
    await context.input(() => this.send(binding, "DOM.focus", { backendNodeId: binding.backendNodeId }));
    await this.focusedFacts(context, binding, text !== undefined);
    if (text !== undefined) await context.input(() => this.send(binding, "Input.insertText", { text }));
    const starts = this.navigationStarts, inputs = this.inputs;
    if (keys) await this.input!.chord(binding, keys, async () => {
      try { await this.focusedFacts(context, binding, false); }
      catch (error) {
        // The key has done its work once the page it was pressed on is on its way out (Enter in a search box).
        if (!context.cancellation && this.inputs > inputs && await this.pageLeft(context, binding, starts)) return "left";
        // As from a keyboard, a keystroke that has begun ends on the element that took the focus from one just replaced.
        if (!anyFocus || !this.entered || context.cancellation || (error instanceof EngineError && error.code !== "stale_target")) throw error;
        await this.focusHandedOver(context, binding);
      }
    });
    return { state: "not_requested" };
  }
  /** Whether the document of this element was replaced, or its page began to load another, since `starts`. */
  private async pageLeft(context: CommandContext, binding: NodeBinding, starts: number): Promise<boolean> {
    for (const until = performance.now() + 500;;) {
      const frame = this.directory.frames(binding.pageId).find(item => item.frameId === binding.frameId);
      if (!frame || frame.documentGeneration !== binding.documentGeneration || this.navigationStarts !== starts) return true;
      if (performance.now() >= until) return false;
      await this.waitForCondition(context, context.deadline, 25);
    }
  }
  private async focusHandedOver(context: CommandContext, page: EnginePageStamp): Promise<void> {
    for (const until = performance.now() + 500; performance.now() < until;) {
      try { await this.resolver.focused(context, page); return; }
      catch { await this.waitForCondition(context, context.deadline, 25); }
    }
  }

  /** What has the focus. Frames still joining get the moment `locate` gives them; past it they are left out, as the focus
   * is one element, or none, whatever they turn out to hold. Nothing was dispatched yet. */
  private async focused(context: CommandContext, page: EnginePageStamp, inspection?: { editable?: boolean; actionable?: boolean; allowSensitive?: boolean }): Promise<NodeBinding> {
    const started = performance.now();
    while (this.resolver.isSettling() && performance.now() - started < SETTLE_MS && context.deadline - performance.now() >= 100) await this.waitForCondition(context, context.deadline, 50);
    return this.resolver.focused(context, page, inspection);
  }
  private async pressGlobal(context: CommandContext, page: EnginePageStamp, keys: readonly string[] | undefined, text: string | undefined): Promise<EnginePostcondition> {
    let binding: NodeBinding;
    try { binding = await this.focused(context, page); }
    catch (error) {
      // Nothing has focus (after a click on empty space): keys go to the page, as from a keyboard,
      // so Tab reaches the first control. Text still needs a focused field.
      // Keys after a field the page is replacing belong to the new field, which gets the focus a moment later.
      if (error instanceof EngineError && error.code === "not_found" && (this.replacing || await this.lastFieldGone(context, page))) throw new EngineError("stale_target");
      if (!(error instanceof EngineError && error.code === "not_found") || text !== undefined || !keys?.length) throw error;
      await this.input!.chord(this.directory.binding(page, 1), keys, async () => undefined);
      return { state: "not_requested" };
    }
    return this.press(context, binding, keys, text, true);
  }

  private async ownList(context: CommandContext, binding: NodeBinding): Promise<NodeBinding> {
    return this.onElement(context, binding, async objectId => {
      const list = string(object((await context.read(() => this.send(binding, "Runtime.callFunctionOn", { objectId, functionDeclaration: "function(){return this.localName==='option'?this.closest('select'):null;}", silent: true }))).result).objectId);
      if (!list) return binding;
      const node = object((await context.read(() => this.send(binding, "DOM.describeNode", { objectId: list }))).node);
      return Number.isSafeInteger(node.backendNodeId) ? { ...binding, backendNodeId: Number(node.backendNodeId) } : binding;
    });
  }
  private async select(context: CommandContext, binding: NodeBinding, facts: Awaited<ReturnType<TargetResolver["inspect"]>>, value: string): Promise<EnginePostcondition> {
    if (facts.tag === "select") {
      if (facts.multiple) throw new EngineError("unsupported_capability");
      return this.onElement(context, binding, async objectId => {
        const option = await context.read(() => this.send(binding, "Runtime.callFunctionOn", {
          objectId,
          functionDeclaration: "function(value){if(!this.options||this.options.length>4096)return {limited:true};const options=[];for(let index=0;index<this.options.length;index++){const option=this.options[index],label=String(option.textContent||'').trim(),candidate=String(option.value);if(label.length>65536||candidate.length>65536)return {limited:true};options.push({index,value:candidate,label,disabled:!!option.disabled||(option.parentElement?.localName==='optgroup'&&option.parentElement.disabled)});}const text=label=>label.replace(/\\s+/g,' ').toLowerCase(),part=text(value).trim();let matches=options.filter(option=>option.value===value||option.label===value);if(!matches.length&&part)matches=options.filter(option=>text(option.label)===part);if(!matches.length&&part)matches=options.filter(option=>text(option.label).startsWith(part)&&!/[\\p{L}\\p{N}]/u.test(text(option.label).charAt(part.length)));if(!matches.length&&part)matches=options.filter(option=>text(option.label).includes(part));return {matches:matches.slice(0,20),count:matches.length,all:options.length,some:options.slice(0,20).map(option=>option.label.slice(0,80)),enabled:options.filter(option=>!option.disabled).map(option=>({index:option.index,label:option.label}))};}",
          arguments: [{ value }], returnByValue: true, silent: true, throwOnSideEffect: true,
        }));
        const details = object(object(option.result).value);
        if(option.exceptionDetails)throw new EngineError('evidence_unavailable');
        if(details.limited===true)throw new EngineError('search_incomplete');
        const matches = array(details.matches);
        const quoted = (text: string) => JSON.stringify(text), told = (labels: readonly unknown[], count: number) => `${labels.slice(0, 20).map(label => quoted(String(label).slice(0, 80))).join(", ")}${count > 20 ? `, and ${count - 20} more` : ""}`;
        if (matches.length > 1) throw new EngineError("ambiguous", undefined, `${Number(details.count)} options have ${quoted(value.slice(0, 80))}: ${told(matches.map(match => match.label), Number(details.count))}. Give one whole.`);
        const selected = matches[0];
        if (!selected) throw new EngineError("not_found", undefined, `No option has ${quoted(value.slice(0, 80))}. It has ${Number(details.all)}: ${told(Array.isArray(details.some) ? details.some : [], Number(details.all))}.`);
        // Chosen by a part of its words: say which it was.
        if (selected.label !== value && selected.value !== value) this.stepFacts = { ...this.stepFacts, hit: { role: "option", name: String(selected.label).slice(0, 160) } };
        if (selected.disabled === true) throw new EngineError("target_not_editable");
        const enabled = array(details.enabled);
        const enabledIndex = enabled.findIndex(candidate => Number(candidate.index) === Number(selected.index));
        if (enabledIndex < 0) throw new EngineError("target_not_editable");
        if (process.platform === "darwin") {
          // macOS menu-list selects ignore arrow keys while closed and open a
          // popup instead; the platform's native keyboard path is type-ahead.
          const label = String(selected.label ?? "");
          const folded = label.toLocaleLowerCase();
          if (!/^[\x20-\x7e]{1,256}$/.test(label) || label.startsWith(" ")) throw new EngineError("unsupported_capability");
          if (enabled.some(candidate => Number(candidate.index) !== Number(selected.index) && String(candidate.label ?? "").toLocaleLowerCase().startsWith(folded))) throw new EngineError("ambiguous");
          context.ensureInputCapacity(2 + label.length * 3);
          // Type-ahead appends to recent keys until the select loses focus, so a
          // second select within a second would search for both labels at once.
          if (facts.focused) await context.input(() => this.send(binding, "Runtime.callFunctionOn", { objectId, functionDeclaration: "function(){this.blur();}", silent: true }));
          await context.input(() => this.send(binding, "DOM.focus", { backendNodeId: binding.backendNodeId }));
          for (const character of label) await this.key(context, binding, character);
        } else {
          context.ensureInputCapacity(1 + 2 + enabledIndex * 2 + 3);
          await context.input(() => this.send(binding, "DOM.focus", { backendNodeId: binding.backendNodeId }));
          await this.key(context, binding, "Home");
          for (let step = 0; step < enabledIndex; step += 1) await this.key(context, binding, "ArrowDown");
          await this.key(context, binding, "Enter");
        }
        const after = await this.resolver.inspect(context, binding, { editable: false });
        return { state: after.value === String(selected.value) ? "met" : "not_met", kind: "value" };
      });
    }
    throw new EngineError("unsupported_capability");
  }

  private async key(context: CommandContext, binding: NodeBinding, key: string): Promise<void> {
    context.checkpoint();
    await this.input!.chord(binding, [key], async () => { await this.focusedFacts(context, binding, false); });
  }

  private async navigate(context: CommandContext, page: EnginePageStamp, url: string): Promise<EnginePostcondition> {
    const root = this.directory.binding(page, 1);
    const before = this.directory.stamp(page.pageId).documentGeneration;
    const result = await this.leave(context, page, () => this.send(root, "Page.navigate", { url }));
    if (result.errorText) throw this.notLoaded(result.errorText, url);
    const loaderId = string(result.loaderId);
    if (loaderId) {
      // A committed document that is still parsing (a stalled script in its head) is the navigation's
      // result; its observation says it is loading instead of the whole budget being spent waiting.
      await this.waitForDocument(context, loaderId, page.pageId, before, parseDeadline(context));
      await this.waitForGeneration(context, page.pageId, before);
    } else {
      // A fragment navigation does not create a new document generation.
      const location = await context.read(() => this.send(root, "Runtime.evaluate", { expression: "location.href", returnByValue: true, silent: true }));
      if (object(location.result).value !== url) throw new EngineError("navigation_failed");
    }
    return { state: "met", kind: "navigation" };
  }

  /** Leaves the page. In a person's own browser the page is asked first whether it wants to be left ("Leave site?"): Chrome's
   * own dialog for it comes up in front of whatever the person is doing. A page that minds is reported as that dialog. */
  private async leave(context: CommandContext, page: EnginePageStamp, go: () => Promise<RecordValue>): Promise<RecordValue> {
    if (this.connection.borrowedTab !== true) return context.input(go);
    const everyFrame = (expression: string) => within(Promise.all(this.directory.frames(page.pageId).slice(0, FRAMES_ASKED).map(async frame => {
      const binding = this.directory.binding(frame, 1), contextId = await this.readonlyWorlds.context(binding);
      return object((await this.connection.wire.send("Runtime.evaluate", { expression, contextId, returnByValue: true, silent: true }, this.directory.route(binding))).result).value === true;
    }).map(asked => asked.catch(() => false))), 1_000).catch(() => [false]);
    if (!(await context.read(() => everyFrame(MINDS_LEAVING))).includes(true)) return context.input(go);
    const route = this.directory.route(this.directory.binding(page, 1));
    this.dialogs.set(route, { id: `dialog${this.nextDialog++}`, pageId: page.pageId, route, type: "beforeunload", message: "", leave: async () => { await everyFrame(LEAVES_ANYWAY); return go(); } });
    throw new EngineError("dialog_opened");
  }
  /** Runs a click. In a person's own browser a link that opens a tab of its own is opened by the adapter, behind the
   * person's work: a tab the page opens brings the window to the front. */
  private async clicking(context: CommandContext, binding: NodeBinding, click: () => Promise<void>): Promise<void> {
    if (this.connection.borrowedTab !== true || this.connection.opensLinks !== true) return click();
    const route = this.directory.route(binding), ask = async (expression: string) => object((await this.connection.wire.send("Runtime.evaluate", { expression, contextId: await this.readonlyWorlds.context(binding), returnByValue: true, silent: true }, route)).result).value;
    const none = (error: unknown) => { context.checkpoint(); if (error instanceof EngineError && error.code === "dialog_opened") throw error; };
    await context.read(() => ask(TAKES_LINK)).catch(none);
    await click();
    // A page that took the click is waited for as long as the command may take: given up sooner, its link would open nowhere.
    const url = await context.read(() => this.dialogAware(ask(LINK_TAKEN), binding.pageId)).catch(none);
    if (typeof url === "string") await this.connection.wire.send("Newton.openLink", { url }, this.directory.route(this.directory.binding(this.directory.stamp(binding.pageId), 1)));
  }

  /** A page that did not load, with the browser's own reason (net::ERR_NAME_NOT_RESOLVED), which tells a wrong address from a site
   * that is down. Behind a proxy, only the proxy knows it. */
  private notLoaded(reason: unknown, url?: string): EngineError {
    const code = (url && this.connection.whyNotLoaded?.(url)) || /^net::(ERR_[A-Z0-9_]{1,60})$/u.exec(string(reason))?.[1];
    return new EngineError("navigation_failed", undefined, !code ? undefined : code.startsWith("ERR_") ? `The browser could not load the address: ${code}.` : `Not opened: ${code}.`);
  }
  private async history(context: CommandContext, page: EnginePageStamp, kind: "back" | "forward" | "reload"): Promise<EnginePostcondition> {
    const root = this.directory.binding(page, 1);
    const before = this.directory.stamp(page.pageId).documentGeneration;
    if (kind === "reload") {
      const result = await this.leave(context, page, () => this.send(root, "Page.reload", {}));
      if (result.errorText) throw this.notLoaded(result.errorText);
      await this.waitForGeneration(context, page.pageId, before);
      return { state: "met", kind: "navigation" };
    }
    const history = await context.read(() => this.send(root, "Page.getNavigationHistory", {}));
    const entries = array(history.entries); const current = Number(history.currentIndex);
    if (!Number.isSafeInteger(current) || current < 0 || current >= entries.length) throw new EngineError("evidence_unavailable");
    const targetIndex = kind === "back" ? current - 1 : current + 1;
    if (targetIndex < 0 || targetIndex >= entries.length) return { state: "not_met", kind: "navigation" };
    const targetEntry = object(entries[targetIndex]);
    // Chromium keeps the bootstrap about:blank entry in the page history even
    // after the required initial URL is loaded. It is not an operator page and
    // cannot be navigated to reliably through the attached page session.
    if (targetIndex === 0 && string(targetEntry.url) === "about:blank") return { state: "not_met", kind: "navigation" };
    const entryId = Number(targetEntry.id);
    if (!Number.isSafeInteger(entryId)) throw new EngineError("evidence_unavailable");
    const move = this.historyMove = { pageId: page.pageId, url: pageAddress(string(targetEntry.url)), arrived: false };
    try {
      const result = await this.leave(context, page, () => this.send(root, "Page.navigateToHistoryEntry", { entryId }));
      if (result.errorText) throw this.notLoaded(result.errorText, string(targetEntry.url));
      await this.waitForHistoryIndex(context, page.pageId, targetIndex, () => move.arrived || this.directory.stamp(page.pageId).documentGeneration > before);
    } finally { if (this.historyMove === move) this.historyMove = undefined; }
    return { state: "met", kind: "navigation" };
  }

  private async scroll(context: CommandContext, page: EnginePageStamp, x: number, y: number, target?: EngineTarget): Promise<EnginePostcondition> {
    const binding = target ? await this.locate(context, page, target) : this.directory.binding(page, 1);
    if (target) {
      await this.preparePointerDocument(context,binding);
      const facts=await this.resolver.inspect(context,binding,{editable:false,pointer:true});
      if(facts.pointerInView===false){
        // Here the scroll is the step itself, so it counts as sent.
        this.gentle++;
        await context.input(()=>this.send(binding,'DOM.scrollIntoViewIfNeeded',{backendNodeId:binding.backendNodeId}));
        const current=await this.resolver.inspect(context,binding,{editable:false,pointer:true});
        if(!current.pointerInView)throw new EngineError('target_not_editable',undefined,OUT_OF_VIEW);
      }
      if (!x && !y) return { state: "met", kind: "visible" };
      // A frame element scrolls the document shown in it (an editor's preview), in that frame's own renderer.
      if (facts.tag === "iframe" || facts.tag === "frame") for (const frame of this.directory.frames(page.pageId)) {
        if (this.directory.owner(frame)?.frameId !== binding.frameId) continue;
        if ((await context.read(() => this.send(binding, "DOM.getFrameOwner", { frameId: frame.frameId }))).backendNodeId !== binding.backendNodeId) continue;
        const content = object((await context.read(() => this.send(binding, "DOM.getBoxModel", { backendNodeId: binding.backendNodeId }))).model).content;
        if (!Array.isArray(content) || content.length !== 8 || !content.every(finiteNumber)) throw new EngineError("evidence_unavailable");
        const quad = content as number[];
        return this.wheelAt(context, page, await this.framePoint(context, binding, (quad[0]! + quad[4]!) / 2, (quad[1]! + quad[5]!) / 2), x, y);
      }
    }
    const point = target ? await this.pointerPoint(context, binding) : { x: 1, y: 1 };
    let objectId: string | undefined;
    try {
      if (target) {
        const resolved = await context.read(() => this.send(binding, "DOM.resolveNode", { backendNodeId: binding.backendNodeId }));
        objectId = string(object(resolved.object).objectId);
        if (!objectId) throw new EngineError("stale_target");
      }
      const offset = async () => {
        const result = await context.read(() => this.send(binding, objectId ? "Runtime.callFunctionOn" : "Runtime.evaluate", objectId
          ? { objectId, functionDeclaration: "function(){return {x:this.scrollLeft,y:this.scrollTop,connected:this.isConnected,visibility:this.ownerDocument.visibilityState};}", returnByValue: true, silent: true, throwOnSideEffect: true }
          : { expression: "({x:scrollX,y:scrollY,visibility:document.visibilityState})", returnByValue: true, silent: true }));
        const point = object(object(result.result).value);
        if (objectId && point.connected !== true) throw new EngineError("stale_target");
        if (!finiteNumber(point.x) || !finiteNumber(point.y)) throw new EngineError("evidence_unavailable");
        if (point.visibility !== "hidden" && point.visibility !== "visible") throw new EngineError("evidence_unavailable");
        return { x: point.x, y: point.y, visibility: point.visibility };
      };
      const before = await offset();
      const wheel = context.input(() => this.send(binding, "Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: x, deltaY: y, button: "none" }));
      // Chromium's wheel dispatch waits on a compositor visual-state callback.
      // Hidden tabs have no periodic frames. A viewport observation allows
      // that callback to run without activating the tab or emulating visibility.
      // Do not retry input; the one wheel remains the only effectful operation.
      const frame = before.visibility === "hidden" ? this.observeViewportFrame(context, page.pageId) : Promise.resolve();
      // The wheel acknowledgement and its actual offset decide the receipt.
      // Another tab's native modal can withhold screenshot completion even after
      // this tab scrolled; an optional observation must not stall verified input.
      void frame.catch(() => undefined);
      await wheel;
      // Wheel acknowledgement precedes compositor scroll application. Observe the
      // actual offset transition; do not label an immediate unchanged sample a failure.
      return await this.scrolled(context, binding, before.visibility === "visible", async () => { const after = await offset(); return before.x !== after.x || before.y !== after.y; });
    } finally { if (objectId) void this.send(binding, "Runtime.releaseObject", { objectId }).catch(() => undefined); }
  }

  /** One wheel at a point of a frame's viewport. Met when the window or any scroller around the element under the
   * point moved: editors and app shells scroll an inner container, not the document. */
  private async wheelAt(context: CommandContext, page: EnginePageStamp, point: { binding: NodeBinding; x: number; y: number }, x: number, y: number): Promise<EnginePostcondition> {
    const { binding } = point;
    const scroll = object(object((await context.read(() => this.send(binding, "Runtime.evaluate", { expression: "({x:scrollX,y:scrollY})", returnByValue: true, silent: true }))).result).value);
    if (!finiteNumber(scroll.x) || !finiteNumber(scroll.y)) throw new EngineError("evidence_unavailable");
    const documentPoint = { x: Math.round(point.x + scroll.x), y: Math.round(point.y + scroll.y) };
    const hit = await context.read(() => this.send(binding, "DOM.getNodeForLocation", { ...documentPoint, includeUserAgentShadowDOM: false }));
    const frame = this.directory.frames(page.pageId).find(item => item.frameId === hit.frameId) ?? binding;
    const node = this.directory.binding(frame, Number(hit.backendNodeId));
    return this.onElement(context, node, async objectId => {
      const offsets = async () => {
        const result = await context.read(() => this.send(node, "Runtime.callFunctionOn", { objectId, returnByValue: true, silent: true,
          functionDeclaration: "function(){const d=this.ownerDocument,s=[d.visibilityState,d.defaultView.scrollX,d.defaultView.scrollY];for(let n=this,i=0;n&&i<256;i++,n=n.parentElement||(n.getRootNode&&n.getRootNode().host)||null)s.push(n.scrollLeft,n.scrollTop);return s.join(',');}" }));
        const value = object(result.result).value;
        if (result.exceptionDetails || typeof value !== "string") throw new EngineError("evidence_unavailable");
        return value;
      };
      const before = await offsets();
      const wheel = context.input(() => this.send(binding, "Input.dispatchMouseEvent", { type: "mouseWheel", x: point.x, y: point.y, deltaX: x, deltaY: y, button: "none" }));
      const frameShown = before.startsWith("hidden") ? this.observeViewportFrame(context, page.pageId) : Promise.resolve();
      void frameShown.catch(() => undefined);
      await wheel;
      return await this.scrolled(context, binding, before.startsWith("visible"), async () => await offsets() !== before);
    });
  }
  /** Whether a wheel moved anything. A busy page applies it with its next frame, so a page in view has not stayed put
   * until it drew two frames after the wheel; a hidden one draws none and gets the short look only. */
  private async scrolled(context: CommandContext, binding: NodeBinding, inView: boolean, moved: () => Promise<boolean>): Promise<EnginePostcondition> {
    const started = performance.now(), last = Math.min(context.deadline, started + (inView ? SCROLL_DRAWN_MS : SCROLL_LOOK_MS));
    let drawn = !inView;
    if (inView) void context.read(() => this.send(binding, "Runtime.evaluate", { expression: "new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(1))))", awaitPromise: true, returnByValue: true, silent: true }))
      .then(() => { drawn = true; this.wakeConditions(); }, () => undefined);
    for (;;) {
      const final = drawn && performance.now() - started >= SCROLL_LOOK_MS;
      if (await moved()) return { state: "met", kind: "visible" };
      if (final || performance.now() >= last) return { state: "unknown", kind: "visible" };
      try { await this.waitForCondition(context, last, 16); }
      catch (error) { if (context.cancellation || !(error instanceof EngineError) || error.code !== "timed_out") throw error; }
    }
  }
  private async observeViewportFrame(context: CommandContext, pageId: string): Promise<void> {
    const pending = this.viewportFrames.get(pageId);
    if (pending) return context.read(() => pending);
    const root = this.directory.binding(this.directory.stamp(pageId), 1);
    // Pixels are neither retained nor exposed. A full viewport is necessary:
    // a 1px clip does not reliably commit off-clip scroll-layer updates.
    const operation = context.read(() => this.send(root, "Page.captureScreenshot", { format: "jpeg", quality: 1, captureBeyondViewport: false })).then(() => { this.directory.route(root); });
    this.viewportFrames.set(pageId, operation);
    try { await operation; }
    finally { if (this.viewportFrames.get(pageId) === operation) this.viewportFrames.delete(pageId); }
  }

  /** A hidden tab of the operator's browser runs no frames, so pages that render on a frame
   * (virtualized grids, deferred commits) keep a DOM behind what a screenshot shows. One observed
   * frame brings it up to date before a read or a wait check; a frame that never comes is skipped. */
  private async renderHidden(context: CommandContext, page: EnginePageStamp): Promise<void> {
    if (this.connection.borrowedTab !== true) return;
    const root = this.directory.binding(page, 1);
    const result = await context.read(() => this.send(root, "Runtime.evaluate", { expression: "document.visibilityState", returnByValue: true, silent: true }));
    if (object(result.result).value !== "hidden") return;
    const frame = this.observeViewportFrame(context, page.pageId);
    void frame.catch(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([frame, new Promise<void>(resolve => { timer = setTimeout(resolve, HIDDEN_FRAME_MS); })]); }
    finally { clearTimeout(timer); }
    context.checkpoint();
  }
  private async preparePointerDocument(context: CommandContext, binding: NodeBinding): Promise<void> {
    if (this.pointerDocuments.get(binding.frameId) === binding.documentGeneration) return;
    const root = this.directory.binding(this.directory.stamp(binding.pageId), 1);
    const result = await context.read(() => this.send(root, "Runtime.evaluate", { expression: "document.visibilityState", returnByValue: true, silent: true }));
    const visibility = object(result.result).value;
    if (visibility !== "hidden" && visibility !== "visible") throw new EngineError("evidence_unavailable");
    // Newly loaded hidden headed tabs can acknowledge but discard mouse presses
    // before first paint. Observe that frame once per document before any press.
    if (visibility === "hidden") await this.observeViewportFrame(context, binding.pageId);
    this.directory.route(binding);
    this.pointerDocuments.set(binding.frameId, binding.documentGeneration);
    while (this.pointerDocuments.size > 256) this.pointerDocuments.delete(this.pointerDocuments.keys().next().value!);
  }

  private async waitFor(context: CommandContext, page: EnginePageStamp, waitFor: EngineWaitFor, wholeCommand = false): Promise<EnginePostcondition> {
    if (waitFor.ms !== undefined) {
      const from = performance.now(), until = from + waitFor.ms;
      if (waitFor.ms > STILL_MS && waitFor.keepWaiting !== true && await this.stoodStill(context, page, from, until)) {
        const seconds = (ms: number) => Number((ms / 1000).toFixed(1));
        this.stepFacts = { ...this.stepFacts, endedEarly: `Waited ${seconds(performance.now() - from)} of ${seconds(waitFor.ms)} s: the page has stood still for ${STILL_MS / 1000} s with nothing loading. For what this page cannot show (a job on a server, another site), keepWaiting: true waits it all.` };
        return { state: "met", kind: "condition", condition: "still" };
      }
      while (performance.now() < until) await this.waitForCondition(context, context.deadline, Math.max(1, until - performance.now()));
      return { state: "met", kind: "condition", condition: "ms" };
    }
    const from = performance.now();
    if (waitFor.state === "settled") {
      const settled = await this.settle(context, page, Math.min(context.deadline, from + (waitFor.timeoutMs ?? SETTLE_WAIT_MS))), waited = Math.round(performance.now() - from);
      if (waited >= 1_000) this.stepFacts = { ...this.stepFacts, waitedMs: waited };
      return settled;
    }
    // Leave a moment of the command to say what the page shows instead.
    const reserve = Math.min(1_000, Math.max(0, context.deadline - from) * 0.15);
    const deadline = Math.min(context.deadline - reserve, waitFor.timeoutMs !== undefined ? from + waitFor.timeoutMs : wholeCommand ? context.deadline : from + 10_000);
    const pulses: PagePulses = { frames: new Map(), pending: new Map() };
    // Something waited to go, and never seen, may not have come yet: what the last step asked for is still on its way.
    const goes = waitFor.state === "hidden" || waitFor.state === "detached", since = this.lastInputAt - 50;
    let probeMs = WAIT_PROBE_MS, incomplete: unknown, seen = !goes;
    const early = () => !seen && (this.pendingNavigations.has(page.pageId) || this.requests.openSince(page.pageId, since) === "own");
    for (;;) {
      context.checkpoint();
      const current = this.directory.stamp(page.pageId), checked = performance.now();
      try {
        const coming = early(), met = await this.probe(() => this.waitFact(context, current, waitFor), deadline, probeMs);
        if (!met) seen = true;
        else if (!coming && !early()) return { state: "met", kind: "condition", condition: waitFor.state ?? (waitFor.target ? "attached" : waitFor.url ? "url" : waitFor.title ? "title" : "text") };
        incomplete = undefined;
      } catch (error) {
        // Navigation can replace the document between two read-only probes, and Chromium can invalidate frontend DOM IDs
        // again after it. That invalidates the probe, not the already-dispatched input: ask the new document, never replay.
        // A page still loading (frames attaching, a search that cannot finish yet) is not an answer either: keep
        // waiting for it to change until the wait's deadline, then report why it never settled.
        // An embedded frame replaced mid-read fails the probe the same way ("no node with given id") while the page's own
        // document stays, and a frame that left can hold a read for good; a longer bound follows a probe that ran out.
        if (context.cancellation || !retryableProbe(error)) throw error;
        incomplete = error;
        if (error instanceof EngineError && error.code === "timed_out") { probeMs *= 2; incomplete = undefined; }
      }
      // A check that could not finish is asked again soon. One that did: look again when the page changed, never more than half the time, and once a second for what it does not announce.
      const gap = Math.min(500, Math.max(50, 2 * (performance.now() - checked)));
      if (performance.now() < deadline) await this.pageChange(context, current, pulses, Math.min(deadline, checked + gap), incomplete ? Math.min(deadline, checked + Math.max(gap, 250)) : deadline);
      if (performance.now() >= deadline) {
        if (incomplete) throw incomplete;
        throw await this.unmet(context, page, waitFor, `Not there after ${((performance.now() - from) / 1000).toFixed(1)} s.`);
      }
      // Stillness from before the wait says nothing: the click that led here may not have changed the page yet.
      if (!incomplete && waitFor.keepWaiting !== true && performance.now() - from >= STILL_MS && this.stillFor(page, pulses, STILL_MS, true))
        throw await this.unmet(context, page, waitFor, `Not there, and the page has stood still with nothing loading for ${STILL_MS / 1000} s, so the wait ended after ${((performance.now() - from) / 1000).toFixed(1)} s. If it comes from outside the page (a job on a server), wait with keepWaiting: true.`);
    }
  }
  /** Whether the page stood still for STILL_MS before `until`. A page that cannot be looked at has not. */
  private async stoodStill(context: CommandContext, page: EnginePageStamp, from: number, until: number): Promise<boolean> {
    // What already turned as the wait began may be the work waited for, so it holds the wait however long it turns.
    const pulses: PagePulses = { frames: new Map(), pending: new Map(), from };
    try {
      while (performance.now() < until) {
        await this.pageChange(context, this.directory.stamp(page.pageId), pulses, 0, until);
        if (performance.now() - from >= STILL_MS && this.stillFor(page, pulses, STILL_MS, true)) return true;
      }
    } catch (error) { if (context.cancellation) throw error; }
    return false;
  }
  /** Until the page loaded and has not changed or fetched anything for a moment. A page that never rests is not a failure:
   * the wait ends at its limit and says so. */
  private async settle(context: CommandContext, page: EnginePageStamp, deadline: number): Promise<EnginePostcondition> {
    const pulses: PagePulses = { frames: new Map(), pending: new Map() };
    while (performance.now() < deadline) {
      const current = this.directory.stamp(page.pageId);
      await this.pageChange(context, current, pulses, 0, Math.min(deadline, performance.now() + SETTLED_MS + 50), SETTLED_MS);
      if (this.stillFor(page, pulses, SETTLED_MS, false)) return { state: "met", kind: "condition", condition: "settled" };
      // Loaded, nothing on its way, and for a while only what it changes over and over.
      if (this.stillFor(page, pulses, REPEATING_MS, false, true)) return { state: "met", kind: "condition", condition: "settled" };
    }
    context.checkpoint();
    return { state: "met", kind: "condition", condition: "still_changing" };
  }
  /** Waits until a frame of the page changed (or the browser reported something about it), not before `notBefore`, at
   * most a second. Each frame has at most one question open, so a page that changes all the time piles up none. A page of
   * ads holds a hundred frames, nearly all of them helpers that show nothing: those are asked once. */
  private async pageChange(context: CommandContext, page: EnginePageStamp, pulses: PagePulses, notBefore: number, deadline: number, pulseMs = PULSE_MS): Promise<void> {
    const keys = new Set<string>();
    let wake!: () => void;
    const changed = new Promise<void>(resolve => { wake = resolve; });
    for (const frame of this.directory.frames(page.pageId)) {
      const key = `${frame.frameId}:${frame.documentGeneration}`, known = pulses.frames.get(key);
      keys.add(key);
      if (known?.small && frame.frameId !== page.frameId || pulses.pending.size >= FRAMES_ASKED && !pulses.pending.has(key)) continue;
      let binding: NodeBinding, route: string;
      try { binding = this.directory.binding(frame, 1); route = this.directory.route(binding); } catch { continue; }
      if (this.requests.claim(route) && !this.diagnostics.isEnabled("network")) void this.connection.wire.send("Network.enable", { maxTotalBufferSize: 1, maxResourceBufferSize: 1 }, route).catch(() => undefined);
      const asked = pulses.pending.get(key) ?? (async () => {
        const contextId = await this.readonlyWorlds.context(binding);
        const reply = await this.connection.wire.send("Runtime.evaluate", { expression: pulseExpression(known?.count ?? -1, pulseMs, pulses.from === undefined ? undefined : 15_000 + performance.now() - pulses.from), contextId, awaitPromise: true, returnByValue: true, silent: true }, route);
        const pulse = object(object(reply.result).value) as Partial<FramePulse>;
        if (typeof pulse.count !== "number" || typeof pulse.quietMs !== "number") return;
        pulses.frames.set(key, pulse as FramePulse);
      })().catch(() => undefined).finally(() => { pulses.pending.delete(key); });
      pulses.pending.set(key, asked);
      const count = known?.count;
      void asked.then(() => { if (pulses.frames.get(key)?.count !== count) wake(); });
    }
    for (const key of pulses.frames.keys()) if (!keys.has(key)) pulses.frames.delete(key);
    const until = Math.min(deadline, performance.now() + PULSE_MS + 50);
    await context.read(() => Promise.race([changed, this.waitForCondition(context, context.deadline, Math.max(1, until - performance.now()))]));
    while (performance.now() < Math.min(notBefore, deadline)) await this.waitForCondition(context, context.deadline, Math.max(1, Math.min(notBefore, deadline) - performance.now()));
  }
  /** Whether the page loaded and nothing in it changed, moved on or was being fetched for `ms`. */
  private stillFor(page: EnginePageStamp, pulses: PagePulses, ms: number, spinners: boolean, repeating = false, fetching = true): boolean {
    this.prunePendingFrames();
    if (this.pendingNavigations.has(page.pageId) || this.pendingFrames.size || this.pendingAttachments.size || fetching && this.requests.idleMs(page.pageId) < Math.min(ms, 1_000)) return false;
    // A request that ended a second ago without the page changing brought nothing to see: analytics go out all the time.
    const frames = this.directory.frames(page.pageId);
    // A tab's first wait may not know of a request already going, so there the page has to be still for longer.
    const own = pulses.frames.get(`${page.frameId}:${this.directory.stamp(page.pageId).documentGeneration}`);
    if (own && (repeating ? own.freshMs : own.quietMs) < ms * 2 && this.requests.missed(this.directory.route(this.directory.binding(this.directory.stamp(page.pageId), 1)), own.ageMs)) return false;
    return frames.every(frame => {
      const pulse = pulses.frames.get(`${frame.frameId}:${frame.documentGeneration}`);
      if (!pulse) return false;
      // Tracking pixels and hidden helpers do not hold a page up.
      if (pulse.small && frame.frameId !== page.frameId) return true;
      return pulse.loaded && !pulse.working && !(spinners && pulse.running) && (repeating ? pulse.freshMs : pulse.quietMs) >= ms - (spinners ? 0 : 50);
    });
  }
  /** The failure of a wait, with what the page shows instead beside it. */
  private async unmet(context: CommandContext, page: EnginePageStamp, waitFor: EngineWaitFor, detail: string): Promise<EngineError> {
    const target = waitFor.target && "name" in waitFor.target ? waitFor.target.name : undefined;
    const wanted = waitFor.text ?? target;
    const reading = (async () => {
      const read = await this.readText(context, this.directory.stamp(page.pageId));
      const text = "text" in read && typeof read.text === "string" ? read.text : "";
      const lines = [...new Set(text.split("\n").map(line => line.replace(/\s+/gu, " ").trim()).filter(Boolean))];
      const words = [...new Set((wanted ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 1))];
      const nearest = words.length ? lines.map(line => { const lower = line.toLowerCase(); return { line, score: words.filter(word => lower.includes(word)).length / words.length }; })
        .filter(item => item.score >= 0.5).sort((a, b) => b.score - a.score || a.line.length - b.line.length).slice(0, 3).map(item => item.line.slice(0, 120)) : [];
      const current = this.directory.inventory().find(item => item.pageId === page.pageId);
      this.stepFacts = { ...this.stepFacts, seen: { ...(current?.url ? { url: current.url.slice(0, 256) } : {}), ...(current?.title ? { title: current.title.slice(0, 128) } : {}),
        ...(nearest.length ? { nearest } : {}), ...(lines.length ? { text: lines.join(" | ").slice(0, 400) } : {}) } };
    })().catch(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([reading, new Promise<void>(resolve => { timer = setTimeout(resolve, Math.max(0, Math.min(1_500, context.deadline - performance.now() - 50))); })]);
    clearTimeout(timer);
    return new EngineError("timed_out", undefined, detail);
  }

  /** One read-only check with its own bound, so a read that never answers does not use up the whole wait. */
  private async probe<T>(check: () => Promise<T>, deadline: number, boundMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const running = check();
    void running.catch(() => undefined);
    try { return await Promise.race([running, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new EngineError("timed_out")), Math.max(1, Math.min(boundMs, deadline - performance.now()))); })]); }
    finally { clearTimeout(timer); }
  }
  private async waitFact(context: CommandContext, page: EnginePageStamp, waitFor: EngineWaitFor): Promise<boolean> {
    if (waitFor.text || waitFor.target) await this.renderHidden(context, page);
    const root = this.directory.binding(page, 1);
    if (waitFor.url || waitFor.title) {
      const result = await context.read(() => this.send(root, "Runtime.evaluate", { expression: "({url:location.href,title:document.title})", returnByValue: true, silent: true }));
      const current = object(object(result.result).value);
      if (waitFor.url && !urlMatches(string(current.url), waitFor.url)) return false;
      if (waitFor.title && !string(current.title).includes(waitFor.title)) return false;
    }
    if (waitFor.text) {
      let matched = false,incomplete=false,remainingNodes=DOCUMENT_WORK_NODES,remainingChars=DOCUMENT_WORK_CHARS;
      const pending=[...this.directory.frames(page.pageId)],included=new Map<string,NodeBinding>();
      // Admit children only after their visible owner in the parent document.
      // This excludes entire hidden frame families, including remote renderers.
      for(let pass=0;pass<16&&pending.length&&!matched;pass++)for(let index=0;index<pending.length;){
        const frame=pending[index]!,parent=this.directory.owner(frame);
        if(parent===null){pending.splice(index,1);continue;}
        if(parent&&!included.has(parent.frameId)){index++;continue;}
        pending.splice(index,1);
        if(remainingNodes<=0||remainingChars<=0){incomplete=true;break;}
        if(parent&&!await this.frameWithinScope(context,included.get(parent.frameId)!,frame,false,false))continue;
        const document = await this.resolver.document(context, frame);
        included.set(frame.frameId,document);
        const read=await this.readBoundText(context,document,remainingChars,remainingNodes,false,false,waitFor.text);
        remainingNodes-=read.visited??remainingNodes;
        remainingChars-=read.characters??remainingChars;
        incomplete||=read.truncated&&!read.loading;
        if(read.matched){matched=true;break;}
      }
      incomplete||=pending.some(frame=>{const parent=this.directory.owner(frame);return parent===undefined||(parent!==null&&included.has(parent.frameId));});
      if(!matched&&incomplete)throw new EngineError('search_incomplete');
      // Without a target, hidden or detached is about the text: met once it is gone.
      if (!waitFor.target && (waitFor.state === "hidden" || waitFor.state === "detached")) return !matched;
      if (!matched) return false;
    }
    const target = waitFor.target;
    if (!target) return true;
    try {
      // A frame replaced over and over (an ad, an app's helper) does not hide what is there from a wait.
      const binding = await this.resolver.resolve(context, page, target, undefined, true);
      if (!waitFor.state || waitFor.state === "attached") return true;
      const facts = await this.resolver.inspect(context, binding, { editable: false, actionable: false, allowSensitive: true });
      if (waitFor.state === "hidden") return !facts.visible;
      if (waitFor.state === "visible") return facts.visible;
      // A native disabled control, or a custom one marked aria-disabled, is not usable yet.
      if (waitFor.state === "enabled") return !facts.disabled && facts.ariaDisabled !== true;
      if (waitFor.state === "disabled") return facts.disabled || facts.ariaDisabled === true;
      if (waitFor.state === "checked") return facts.checked === true;
      if (waitFor.state === "unchecked") return facts.checked === false;
      if (waitFor.state === "value") return facts.value === waitFor.value;
      return waitFor.state !== "detached";
    } catch (error) {
      if (["not_found", "stale_target", "stale_ref"].includes(String((error as { code?: string }).code))) return waitFor.state === "detached" || waitFor.state === "hidden";
      throw error;
    }
  }
  private async waitForCondition(context: CommandContext, deadline: number, fallbackMs = 250): Promise<void> {
    context.checkpoint();
    const remaining = deadline - performance.now();
    if (remaining <= 0) throw new EngineError("timed_out");
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
      let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
      const wake = () => {
        if (settled) return;
        settled = true;
        if (deadlineTimer) clearTimeout(deadlineTimer);
        if (fallbackTimer) clearTimeout(fallbackTimer);
        this.conditionWaiters.delete(wake);
        resolve();
      };
      deadlineTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (fallbackTimer) clearTimeout(fallbackTimer);
        this.conditionWaiters.delete(wake);
        reject(new EngineError("timed_out"));
      }, remaining);
      fallbackTimer = setTimeout(wake, Math.min(fallbackMs, remaining));
      this.conditionWaiters.add(wake);
    });
    context.checkpoint();
  }
  async observeAfterAction(context: CommandContext, page: EnginePageStamp, budgetValue: number | EngineObservationBudget): Promise<EngineObservation> {
    const budget=asObservationBudget(budgetValue);
    // An action that started a document navigation reports the committed
    // document, not the one being replaced. Keep part of the budget for the read.
    const navigated = await this.awaitCommittedNavigation(context, page);
    if (navigated) { page = navigated; this.localField = undefined; this.localFileNames = undefined; }
    if (this.leaving(page.pageId)) { this.localField = undefined; this.localFileNames = undefined; return this.pendingNavigationView(page); }
    let observed:EngineObservation;
    const field=this.localField;
    try{observed=await this.observeLocalFeedback(context,page,budget);}
    catch(error){
      // Navigation may commit while optional action feedback is being read. Refresh
      // the same page once; never replay input or wait for arbitrary page settling.
      // A field the page replaced after the action is answered with the page as it is now.
      const current=this.directory.stamp(page.pageId),replaced=field!==undefined&&(!(error instanceof EngineError)||error.code==='stale_target');
      if(context.cancellation||!(replaced||(error instanceof EngineError&&error.code==='stale_target'&&current.documentGeneration!==page.documentGeneration)))throw error;
      observed=await this.observe(context,current,budget);
    }
    const before=this.actionPages.get(context);
    if(!before||(observed.state!=='available'&&observed.state!=='incomplete'))return observed;
    while(this.pendingAttachments.size)await context.read(()=>Promise.all([...this.pendingAttachments]));
    const discovered=this.directory.inventory().filter(item=>!before.has(item.pageId));
    if(!discovered.length)return observed;
    const newPages=discovered.slice(0,8).map(item=>({...item,...(item.title?{title:item.title.slice(0,128)}:{}),...(item.url?{url:item.url.slice(0,256)}:{})}));
    let pagesLimited=discovered.length>newPages.length||discovered.some(item=>(item.title?.length??0)>128||(item.url?.length??0)>256);
    let limited=pagesLimited;
    const nodes=[...observed.nodes];
    const view=():EngineObservation=>({...observed,nodes,newPages,...(pagesLimited?{newPagesIncomplete:true}:{}),...(limited?{state:'incomplete',incompleteReason:'output_limit'}:{})});
    // Keep actual page identities in the same exact receipt budget. Omitted local
    // controls or candidate metadata are explicit, with no second browser read.
    while(!budget.fits(view())&&nodes.length){nodes.pop();limited=true;}
    while(!budget.fits(view())&&newPages.length){newPages.pop();pagesLimited=true;limited=true;}
    if(!budget.fits(view()))throw new EngineError('output_budget');
    return view();
  }
  /**
   * A page whose renderer stopped answering is replaced: a new page in the same browser (same
   * identity and sign-ins) opens its last address, and the hung page is closed. Owned browsers only.
   */
  async recover(page: EnginePageStamp): Promise<{ pageId: string; url?: string } | undefined> {
    if (this.closed) return undefined;
    // A person's tab is not replaced: without the link its host goes back for the tab, whose page may answer again by then.
    if (!this.connection.ownsBrowser) { this.connection.drop?.(); return undefined; }
    const url = this.directory.inventory().find(item => item.pageId === page.pageId)?.url;
    const created = await this.connection.wire.send("Target.createTarget", { url: "about:blank" });
    const pageId = string(created.targetId);
    if (!pageId) return undefined;
    const deadline = performance.now() + 10_000;
    while (!this.directory.inventory().some(item => item.pageId === pageId)) {
      if (this.closed || performance.now() > deadline) return undefined;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    await this.connection.wire.send("Target.closeTarget", { targetId: page.pageId }).catch(() => undefined);
    // The hung action's calls went to the closed page and may never settle; it no longer holds input.
    this.input = undefined;
    this.directory.removePage(page.pageId);
    this.pendingNavigations.delete(page.pageId);
    this.directory.select(pageId);
    const route = [...this.routes].find(([, owner]) => owner === pageId)?.[0];
    if (url && route) await this.connection.wire.send("Page.navigate", { url }, route).catch(() => undefined);
    return { pageId, ...(url ? { url } : {}) };
  }
  /** Console records since collection began; the first read starts collecting. */
  async consoleRecords(options: { pageId?: string; level?: ConsoleEntry["level"]; pattern?: string; limit: number; clear?: boolean }) {
    const started = await this.collect("console");
    return { ...(started ? { collecting: "started" as const } : {}), ...this.diagnostics.readConsole({ ...options, ...(options.pageId ? { pageId: this.bindPage(options.pageId).pageId } : {}) }) };
  }
  /** Downloads this session started, oldest first. Owned browsers only. */
  downloadRecords(options: { limit: number }) {
    if (this.closed) throw new EngineError("session_closed");
    return this.downloads.list(options.limit);
  }
  /** Host-only: where a completed download was saved. */
  downloadFile(downloadId: string) {
    if (this.closed) throw new EngineError("session_closed");
    return this.downloads.file(downloadId);
  }
  /** Request metadata since collection began, or one current-origin text body. */
  async networkRecords(options: { pageId?: string; urlPattern?: string; failedOnly?: boolean; requestId?: string; limit: number; maxBytes: number }) {
    const started = await this.collect("network");
    if (options.requestId === undefined) return { ...(started ? { collecting: "started" as const } : {}), ...this.diagnostics.readNetwork({ ...options, ...(options.pageId ? { pageId: this.bindPage(options.pageId).pageId } : {}) }) };
    const page = this.directory.inventory().find(item => item.pageId === this.bindPage(options.pageId).pageId);
    let origin = "";
    try { origin = page?.url ? new URL(page.url).origin : ""; } catch { /* no current origin */ }
    return { response: await this.diagnostics.responseBody(options.requestId, origin, options.maxBytes, (route, method, params) => this.connection.wire.send(method, params, route)) };
  }
  private async collect(kind: DiagnosticKind): Promise<boolean> {
    if (this.closed) throw new EngineError("session_closed");
    if (this.diagnostics.isEnabled(kind)) return false;
    const started = await this.diagnostics.enable(kind, [...this.routes.keys()].map(route => [route, (method: string, params: RecordValue = {}) => this.connection.wire.send(method, params, route)] as [string, (method: string, params?: RecordValue) => Promise<RecordValue>]));
    if (kind === "network") await Promise.all([...this.routes.keys()].map(route => this.connection.wire.send("Target.setAutoAttach", this.autoAttach(), route).catch(() => undefined)));
    return started;
  }
  /** While network is recorded, new frames start paused until their domains are on, so a frame's first requests are
   * recorded too. Only when the connection can resume them: an adapter without the method would leave them paused. */
  private autoAttach(): RecordValue {
    return { autoAttach: true, flatten: true, waitForDebuggerOnStart: this.diagnostics.isEnabled("network") && (this.connection.ownsBrowser === true || this.connection.resumesTargets === true) };
  }
  /** Host-only: events for the embedding process (never the model). */
  subscribeEvents(listener: (event: EngineSessionEvent) => void): () => void { return this.live.subscribe(listener); }
  /** Called on each event that can change what a page shows; a hint to read again, never the read itself. */
  onChange(listener: () => void): () => void { this.changeListeners.add(listener); return () => { this.changeListeners.delete(listener); }; }
  private wakeConditions(): void { this.conditionWaiters.forEach(wake => wake()); this.changeListeners.forEach(listener => listener()); }
  /** Host-only: live JPEG frames of a page (the selected one by default). */
  async subscribeFrames(listener: (frame: EngineFrame) => void | Promise<void>, options: EngineFrameOptions & { pageId?: string } = {}): Promise<() => Promise<void>> {
    if (this.closed) throw new EngineError("session_closed");
    const page = this.bindPage(options.pageId);
    await this.front(page);
    return this.live.subscribeFrames(page.pageId, listener, options);
  }
  /** Host-only: operator input on the same page, used while the session is paused for the operator. */
  async operatorInput(input: EngineOperatorInput, pageId?: string): Promise<void> {
    if (this.closed) throw new EngineError("session_closed");
    const page = this.bindPage(pageId);
    if ((input.type === "mouse" && input.action === "down") || (input.type === "key" && input.action === "down") || input.type === "text") await this.front(page);
    this.personal = true;
    await this.live.operatorInput(this.directory.route(this.directory.binding(page, 1)), input);
  }
  /** Host-only, never model-facing: a person's sign-in in this owned browser, to carry into another session. Cookies; for
   * each origin its pages and frames hold, local storage and IndexedDB (schema and JSON-safe records, best effort); the
   * selected page's session storage. */
  /** The longest a sign-in is read for, outside any command: a page may never answer. */
  static SIGN_IN_MS = 20_000;
  /** Without `storage`, the cookies alone: they come from the browser, whatever its page is doing. */
  async signInState(storage = true): Promise<SignInState> {
    if (this.closed) throw new EngineError("session_closed");
    if (!this.connection.ownsBrowser) throw new EngineError("unsupported_capability");
    const cookies = array((await within(this.connection.wire.send("Storage.getCookies", {}), PageExecutor.SIGN_IN_MS)).cookies);
    const selected = this.bindPage().pageId;
    const origins = storage ? await within(this.signInOrigins(selected), PageExecutor.SIGN_IN_MS) : [];
    const url = this.directory.inventory().find(item => item.pageId === selected)?.url;
    return { cookies, origins, ...(url && /^https?:\/\//u.test(url) ? { url } : {}) };
  }
  /** What each origin of the pages keeps. A page that is frozen, or asks something, never answers this. */
  private async signInOrigins(selected: string): Promise<SignInOrigin[]> {
    const origins: SignInOrigin[] = [];
    const seen = new Set<string>();
    for (const page of [selected, ...this.directory.inventory().map(item => item.pageId).filter(id => id !== selected)]) {
      for (const [origin, frame] of await this.originFrames(page)) {
        if (seen.has(origin) || origins.length >= 32) continue;
        seen.add(origin);
        const local = await this.storageItems(frame.route, origin, true);
        const session = page === selected ? await this.storageItems(frame.route, origin, false) : [];
        const indexedDb = await this.isolatedEvaluate(frame, `(${READ_INDEXED_DB})()`).catch(() => ({ unsupported: true }));
        origins.push({ origin, local, session, indexedDb: object(indexedDb) });
      }
    }
    return origins;
  }
  /** Host-only: forget one site's sign-in in this owned browser (see forgetSiteOnWire). */
  async forgetSite(site: unknown, origins?: unknown): Promise<{ cookies: number; origins: number }> {
    if (this.closed) throw new EngineError("session_closed");
    if (!this.connection.ownsBrowser) throw new EngineError("unsupported_capability");
    return forgetSiteOnWire(this.connection.wire, site, origins, this.directory.route(this.directory.binding(this.directory.stamp(this.bindPage().pageId), 1)));
  }
  /** Host-only: take a person's sign-in from another session into this one and reload the selected page with it. Storage
   * reaches only origins this session's selected page or its frames hold (the browser writes storage through a frame of
   * that origin); the counts say what was written. */
  adoptSignIn(state: SignInState): Promise<SignInAdoption> { return within(this.writeSignIn(state), 3 * PageExecutor.SIGN_IN_MS); }
  private async writeSignIn(state: SignInState): Promise<SignInAdoption> {
    if (this.closed) throw new EngineError("session_closed");
    if (!this.connection.ownsBrowser) throw new EngineError("unsupported_capability");
    const params = state.cookies.slice(0, 4096).map(cookie => ({
      name: string(cookie.name), value: string(cookie.value), domain: string(cookie.domain), path: string(cookie.path) || "/",
      secure: cookie.secure === true, httpOnly: cookie.httpOnly === true,
      ...(typeof cookie.sameSite === "string" ? { sameSite: cookie.sameSite } : {}),
      ...(typeof cookie.priority === "string" ? { priority: cookie.priority } : {}),
      ...(cookie.session !== true && typeof cookie.expires === "number" && cookie.expires > 0 ? { expires: cookie.expires } : {}),
      ...(cookie.partitionKey && typeof cookie.partitionKey === "object" ? { partitionKey: cookie.partitionKey } : {}),
    })).filter(cookie => cookie.name && cookie.domain);
    if (params.length) await this.connection.wire.send("Storage.setCookies", { cookies: params });
    const page = this.bindPage();
    const rootRoute = () => this.directory.route(this.directory.binding(this.directory.stamp(page.pageId), 1));
    let frames = await this.originFrames(page.pageId);
    let localStorageItems = 0, sessionStorageItems = 0, databases = 0, copied = 0, partial = false, unsupported = 0;
    const originsLeftOut: string[] = [];
    const holdsStorage = (origin: SignInOrigin) => origin.local.length > 0 || origin.session.length > 0 || array(object(origin.indexedDb).dbs).length > 0;
    const writeStorage = async (origin: SignInOrigin, frame: { route: string; frameId: string }) => {
      for (const [isLocalStorage, items] of [[true, origin.local], [false, origin.session]] as const) {
        for (const [key, value] of items) {
          const written = await this.connection.wire.send("DOMStorage.setDOMStorageItem", { storageId: { securityOrigin: origin.origin, isLocalStorage }, key, value }, frame.route).then(() => true, () => false);
          if (written && isLocalStorage) localStorageItems++; else if (written) sessionStorageItems++;
        }
      }
    };
    const writeDatabases = async (origin: SignInOrigin, frame: { route: string; frameId: string }) => {
      const dbs = array(object(origin.indexedDb).dbs);
      if (!dbs.length) return;
      const written = object(await this.isolatedEvaluate(frame, `(${WRITE_INDEXED_DB})(${JSON.stringify({ dbs })})`).catch(() => ({ partial: true, copied: 0 })));
      if (written.partial !== false) partial = true;
      copied += typeof written.copied === "number" ? written.copied : 0;
    };
    const absent: SignInOrigin[] = [];
    for (const origin of state.origins) {
      const indexedDb = object(origin.indexedDb), dbs = array(indexedDb.dbs);
      if (indexedDb.unsupported === true) unsupported++;
      if (indexedDb.partial === true) partial = true;
      databases += dbs.length;
      const frame = frames.get(origin.origin);
      if (!frame) { if (holdsStorage(origin)) absent.push(origin); continue; }
      await writeStorage(origin, frame);
      await writeDatabases(origin, frame);
    }
    // Storage is written through a frame of its origin, and session storage belongs to this tab. A sign-in on a
    // separate origin leaves the app's origin out of the session's page (it sits on the sign-in form), so open that
    // origin in this tab first: the page the person ended on, or the origin's root, with page scripts off so a
    // signed-out app cannot send the tab away before its storage is written. That document is replaced right after.
    const sameOrigin = (url: string | undefined, origin: string) => { try { return !!url && new URL(url).origin === origin; } catch { return false; } };
    const open = async (url: string) => {
      const context = new CommandContext(15_000);
      try {
        const before = this.directory.stamp(page.pageId).documentGeneration;
        const navigation = await this.connection.wire.send("Page.navigate", { url }, rootRoute());
        if (navigation.errorText) return;
        if (navigation.loaderId) await this.waitForDocument(context, string(navigation.loaderId), page.pageId, before, parseDeadline(context)).catch(() => false);
        // Embedded cross-site frames attach as their own targets after the document parses.
        if (this.pendingAttachments.size) await context.read(() => Promise.all([...this.pendingAttachments])).catch(() => undefined);
        await this.frameQuiet(context).catch(() => undefined);
      } finally { context.dispose(); }
    };
    // The page the person ended on first: it usually holds the app's origin and its embedded frames' origins at once.
    absent.sort((a, b) => Number(sameOrigin(state.url, b.origin)) - Number(sameOrigin(state.url, a.origin)));
    for (let opened = 0; absent.length && opened < 8; opened++) {
      const next = absent[0]!, route = rootRoute();
      await this.connection.wire.send("Emulation.setScriptExecutionDisabled", { value: true }, route);
      const reached: [SignInOrigin, { route: string; frameId: string }][] = [];
      try {
        await open(sameOrigin(state.url, next.origin) ? state.url! : `${next.origin}/`);
        frames = await this.originFrames(page.pageId);
        for (const origin of [...absent]) {
          const frame = frames.get(origin.origin);
          if (!frame) continue;
          absent.splice(absent.indexOf(origin), 1);
          await writeStorage(origin, frame);
          reached.push([origin, frame]);
        }
      } finally { await this.connection.wire.send("Emulation.setScriptExecutionDisabled", { value: false }, route).catch(() => undefined); }
      for (const [origin, frame] of reached) await writeDatabases(origin, frame);
      // Opening it sent the tab elsewhere (a server redirect): this origin cannot be reached from here.
      if (absent[0] === next) { absent.shift(); originsLeftOut.push(next.origin); if (array(object(next.indexedDb).dbs).length) partial = true; }
    }
    for (const origin of absent) { originsLeftOut.push(origin.origin); if (array(object(origin.indexedDb).dbs).length) partial = true; }
    await this.front(page);
    // Open where the person ended (an app's sign-in route shows its form even when signed in), else reload.
    // Waited for: a read sent meanwhile would land between the two documents and come back empty.
    if (state.url) await open(state.url);
    else {
      const context = new CommandContext(15_000), before = this.directory.stamp(page.pageId).documentGeneration;
      try {
        await this.connection.wire.send("Page.reload", {}, rootRoute());
        await this.waitForGeneration(context, page.pageId, before).catch(() => undefined);
      } finally { context.dispose(); }
    }
    const indexedDb: SignInAdoption["indexedDb"] = unsupported === state.origins.length && state.origins.length > 0 ? "unsupported"
      : partial || unsupported || copied < databases ? "partial" : "copied";
    return { cookies: params.length, localStorageItems, sessionStorageItems, indexedDb, ...(state.url ? { opened: state.url } : {}), originsLeftOut };
  }
  /** One frame per http(s) origin of a page (its own and its embedded frames'), as the browser reports them. */
  private async originFrames(pageId: string): Promise<Map<string, { route: string; frameId: string }>> {
    const found = new Map<string, { route: string; frameId: string }>();
    const routes = new Set(this.directory.frames(pageId).map(frame => this.directory.route(this.directory.binding(frame, 1))));
    for (const route of routes) {
      const tree = await this.connection.wire.send("Page.getFrameTree", {}, route).catch(() => ({} as RecordValue));
      const walk = (node: unknown) => {
        const entry = object(node), frame = object(entry.frame), origin = string(frame.securityOrigin), id = string(frame.id);
        if (id && /^https?:\/\//u.test(origin) && !found.has(origin)) found.set(origin, { route, frameId: id });
        for (const child of array(entry.childFrames)) walk(child);
      };
      walk(object(tree).frameTree);
    }
    return found;
  }
  private async storageItems(route: string, origin: string, isLocalStorage: boolean): Promise<[string, string][]> {
    const read = () => this.connection.wire.send("DOMStorage.getDOMStorageItems", { storageId: { securityOrigin: origin, isLocalStorage } }, route);
    const result = await read().catch(async () => { await this.connection.wire.send("DOMStorage.enable", {}, route).catch(() => undefined); return read(); }).catch(() => ({} as RecordValue));
    return (Array.isArray(result.entries) ? result.entries as unknown[] : []).filter((entry): entry is [string, string] => Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string").slice(0, 4096);
  }
  /** Runs a host script in an isolated world of the frame: it shares the origin's storage, not the page's scripts. */
  private async isolatedEvaluate(frame: { route: string; frameId: string }, expression: string): Promise<unknown> {
    const world = await this.connection.wire.send("Page.createIsolatedWorld", { frameId: frame.frameId, worldName: "newton-sign-in", grantUniveralAccess: false }, frame.route);
    const result = await this.connection.wire.send("Runtime.evaluate", { expression, contextId: world.executionContextId, awaitPromise: true, returnByValue: true, silent: true }, frame.route);
    if (result.exceptionDetails) throw new EngineError("evidence_unavailable");
    return object(result.result).value;
  }
  /**
   * Chrome paints, screencasts and fully runs only the tab in front. A tab the site opens takes the front while the
   * session may keep working on another page, whose reads then stall and whose live view goes blank.
   */
  private async front(page: EnginePageStamp): Promise<void> {
    if (!this.connection.ownsBrowser) return; // Never move the tabs of a person's own browser.
    let route: string;
    try { route = this.directory.route(this.directory.binding(page, 1)); } catch { return; }
    await this.connection.wire.send("Page.bringToFront", {}, route).catch(() => undefined);
  }
  async readyPage(context: CommandContext, page: EnginePageStamp, budget: EngineObservationBudget): Promise<{ page: EnginePageStamp } | { observation: EngineObservation }> {
    await this.front(page);
    const committed = this.pendingNavigations.has(page.pageId) ? await this.awaitCommittedNavigation(context, page) : undefined;
    // Its renderer answers nothing before the dialog is answered.
    if (this.dialogOpen(page.pageId)) return { observation: await this.observe(context, page, budget) };
    return this.pendingNavigations.has(page.pageId) && !committed ? { observation: this.pendingNavigationView(page) } : { page: committed ?? page };
  }
  private dialogOpen(pageId: string): boolean { return [...this.dialogs.values()].some(dialog => dialog.pageId === pageId); }
  /** The page is on its way to another document, and not held by a dialog that asks whether to leave: only an answer ends that. */
  private leaving(pageId: string): boolean { return this.pendingNavigations.has(pageId) && !this.dialogOpen(pageId); }
  leavingView(page: EnginePageStamp): EngineObservation | undefined { return this.leaving(page.pageId) ? this.pendingNavigationView(page) : undefined; }
  // Chromium stalls accessibility reads of a document whose replacement is
  // still loading. Report the pending navigation; the next read gets the new page.
  private pendingNavigationView(page: EnginePageStamp): EngineObservation {
    const url = this.pendingNavigations.get(page.pageId);
    return { state: "incomplete", trust: "untrusted_page_content", scope: "page", page, nodes: [], incompleteReason: "evidence_unavailable",
      navigation: { state: "pending", ...(url ? { url: url.slice(0, 256) } : {}) } };
  }
  private async awaitCommittedNavigation(context: CommandContext, page: EnginePageStamp): Promise<EnginePageStamp | undefined> {
    if (!this.pendingNavigations.has(page.pageId)) {
      const current = this.directory.stamp(page.pageId);
      return current.documentGeneration === page.documentGeneration ? undefined : current;
    }
    const remaining = context.deadline - performance.now();
    const deadline = performance.now() + Math.max(0, remaining - Math.min(2_000, remaining / 4));
    while (this.pendingNavigations.has(page.pageId) && this.directory.stamp(page.pageId).documentGeneration === page.documentGeneration) {
      if (this.dialogOpen(page.pageId) || performance.now() >= deadline) return undefined;
      try { await this.waitForCondition(context, deadline); } catch (error) { if (error instanceof EngineError && error.code === "timed_out") return undefined; throw error; }
    }
    const current = this.directory.stamp(page.pageId);
    if (current.documentGeneration === page.documentGeneration) return undefined;
    // Give the new document a bounded moment to parse; read it as it is after that.
    const loader = this.directory.loader(current), parsed = Math.min(deadline, performance.now() + 1_000);
    while (!this.lifecycle.get(loader)?.has("DOMContentLoaded") && performance.now() < parsed) {
      try { await this.waitForCondition(context, parsed); } catch (error) { if (error instanceof EngineError && error.code === "timed_out") break; throw error; }
    }
    return this.directory.stamp(page.pageId);
  }
  private async observeLocalFeedback(context: CommandContext, page: EnginePageStamp, budgetValue: number | EngineObservationBudget): Promise<EngineObservation> {
    const budget=asObservationBudget(budgetValue);
    const binding = this.localField; this.localField = undefined;
    const fileNames=this.localFileNames;this.localFileNames=undefined;
    if (!binding || this.dialogOpen(page.pageId)) return this.observe(context, page, budget);
    this.directory.route(binding);
    const facts = await this.resolver.inspect(context, binding, { actionable: false, editable: false, allowSensitive: true });
    const tree = await context.read(() => this.send(binding, "Accessibility.getPartialAXTree", { backendNodeId: binding.backendNodeId, fetchRelatives: true }));
    // Error relationships need not include text in a partial AX tree. Read only
    // those explicitly related containers through the same bounded document reader.
    const rawField = array(tree.nodes).find(candidate => candidate.backendDOMNodeId === binding.backendNodeId);
    const errors = array(object(array(rawField?.properties).find(property => property.name === "errormessage")?.value).relatedNodes);
    let validationIncomplete = errors.length > 4;
    for (const related of errors.slice(0,4)) {
      if (typeof related.text === "string" && related.text) continue;
      try {
        const errorBinding = this.directory.binding(binding, Number(related.backendDOMNodeId));
        const read = await this.readBoundText(context,errorBinding,1024,256,true);
        related.text = read.text; validationIncomplete ||= read.truncated;
      } catch(error) { if(context.cancellation)throw error;validationIncomplete=true; }
    }
    const projected = readAXControls(array(tree.nodes));
    const control = projected.controls.find(candidate => candidate.backendNodeId === binding.backendNodeId)??(fileNames&&facts.type==='file'?{view:{role:'button',name:'File input',readonly:false,disabled:facts.disabled}}:undefined);
    if (!control) throw new EngineError("evidence_unavailable");
    const view:Omit<EngineFieldView,'ref'> = { ...control.view,
      ...(facts.readonly ? { readonly: true } : {}), ...(facts.disabled ? { disabled: true } : {}), ...(facts.value === undefined ? {} : { value: facts.value }),...(fileNames&&facts.type==='file'?{fileNames,fileCount:fileNames.length}:{}) };
    // Select the complete public view before allocating its actionable reference.
    const preview=(node:typeof view):EngineObservation=>({state:"incomplete",trust:"untrusted_page_content",scope:"target",page,snapshotId:"s9007199254740991",expiredSnapshots:["s9007199254740991","s9007199254740991"],incompleteReason:"output_limit",nodes:[{...node,ref:"e9007199254740991"}]});
    let selected=view,limited=false;
    if(!budget.fits(preview(selected))){const {value:_value,...withoutValue}=selected;selected=withoutValue;limited=true;}
    if(!budget.fits(preview(selected))){const {fileNames:_fileNames,...withoutNames}=selected;selected=withoutNames;limited=true;}
    if(!budget.fits(preview(selected))){const {context:_context,description:_description,validation:_validation,...essential}=selected;selected=essential;limited=true;}
    if(!budget.fits(preview(selected)))throw new EngineError("output_budget");
    const feedback=[selected],bindings=[binding];
    let relatedIncomplete=false;
    // Only native AX relationships authorize widening an edit's feedback. An
    // ordinary text field keeps its cheap local read; an expanded combobox can
    // return the options needed for the next decision without a page-wide scan.
    const properties=array(rawField?.properties);
    const expanded=object(properties.find(property=>property.name==='expanded')?.value).value;
    if(expanded===true){
      const related=new Set<number>();
      for(const property of properties)if(property.name==='controls'||property.name==='owns'){
        for(const node of array(object(property.value).relatedNodes))if(Number.isSafeInteger(node.backendDOMNodeId)&&Number(node.backendDOMNodeId)>0)related.add(Number(node.backendDOMNodeId));
      }
      relatedIncomplete=related.size>4;
      for(const backendNodeId of [...related].slice(0,4)){
        const relatedBinding=this.directory.binding(binding,backendNodeId);
        try{
          const ax=await readAXSnapshot((method,params)=>context.read(()=>this.send(relatedBinding,method,params)),binding.frameId,backendNodeId,{maxNodes:256,maxExpansionCalls:8});
          const controls=readAXControls(ax.nodes,backendNodeId);
          relatedIncomplete ||= ax.incomplete||controls.incomplete||!controls.foundScope;
          for(const item of controls.controls){
            if(bindings.some(existing=>existing.backendNodeId===item.backendNodeId))continue;
            if(feedback.length>=33){relatedIncomplete=true;break;}
            const candidate={...item.view};
            const proposed={...preview(selected),nodes:[...feedback,candidate].map(node=>({...node,ref:'e9007199254740991'}))};
            if(!budget.fits(proposed)){limited=true;continue;}
            feedback.push(candidate);bindings.push(this.directory.binding(binding,item.backendNodeId));
          }
        }catch(error){
          if(context.cancellation||error instanceof EngineError&&error.code==='stale_target')throw error;
          relatedIncomplete=true;
        }
      }
    }
    const published = this.directory.publish(bindings);
    const incomplete=projected.incomplete||validationIncomplete||relatedIncomplete;
    return { state: !limited && !incomplete ? "available" : "incomplete", trust: "untrusted_page_content", scope: "target", page, snapshotId: published.snapshotId,
      ...(limited?{incompleteReason:"output_limit" as const}:incomplete?{incompleteReason:"work_limit" as const}:{}),expiredSnapshots: published.expiredSnapshots, nodes: feedback.map((node,index)=>({...node,ref:published.refs[index]!})) };
  }
  /** A read of the page's own document, again when the document rebuilt its nodes during it (Chromium: no node with that id). */
  private async whileDocumentStays<T>(context: CommandContext, page: EnginePageStamp, read: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try { return await read(); }
      catch (error) {
        if (context.cancellation || attempt >= 4 || error instanceof EngineError || replyTooLarge(error)) throw error;
        await this.waitForCondition(context, context.deadline, 50 * attempt);
        this.directory.binding(page, 1);
      }
    }
  }
  async observe(context: CommandContext, page: EnginePageStamp, budgetValue: number | EngineObservationBudget, recordMode = false, scope?: EngineTarget, query?: EngineControlQuery): Promise<EngineObservation> {
    const budget=asObservationBudget(budgetValue);
    context.checkpoint();
    const dialog = [...this.dialogs.values()].find(item => item.pageId === page.pageId);
    if (dialog) {
      const view=(end:number):EngineObservation=>({state:end===dialog.message.length?"available":"incomplete",trust:"untrusted_page_content",scope:"dialog",page,nodes:[],...(end===dialog.message.length?{}:{incompleteReason:"output_limit" as const}),dialog:{dialogId:dialog.id,type:dialog.type,message:dialog.message.slice(0,end)}});
      if(budget.fits(view(dialog.message.length)))return view(dialog.message.length);
      let low=0,high=dialog.message.length;
      while(low<high){const middle=Math.ceil((low+high)/2);if(budget.fits(view(middle)))low=middle;else high=middle-1;}
      if(!budget.fits(view(low)))throw new EngineError("output_budget");
      return view(low);
    }
    await this.renderHidden(context, page);
    // Wait for known attachment work, not arbitrary page/network quietness.
    if (this.pendingAttachments.size) await context.read(() => Promise.all([...this.pendingAttachments]));
    // A scope that matches several containers observes the first; the result says how many matched.
    const scopeMatches = { count: 0 };
    const scoped = scope ? await this.resolver.resolve(context, page, scope, scopeMatches) : undefined;
    const candidates: { view: ReturnType<typeof readAXControls>["controls"][number]["view"]; held?: string | undefined; binding: NodeBinding; primary: boolean }[] = [];
    this.prunePendingFrames();
    let incomplete = this.pendingAttachments.size > 0 || this.pendingFrames.size > 0 || this.degraded;
    let readFailed=false;
    let visited = 0;
    // Lifecycle metadata belongs to this document even when its AX tree is not
    // ready yet. Never borrow metadata from a different generation.
    const metadata=this.directory.inventory().find(item=>item.pageId===page.pageId&&item.documentGeneration===page.documentGeneration);
    let title: string | undefined=metadata?.title;
    let url: string | undefined=metadata?.url;
    const includedScopes=new Map<string,NodeBinding>();
    if(scoped){
      includedScopes.set(scoped.frameId,scoped);
      const pending=this.directory.frames(page.pageId).filter(frame=>frame.frameId!==scoped.frameId);
      for(let pass=0;pass<16&&pending.length;pass++){
        let progressed=false;
        for(let index=0;index<pending.length;){
          const frame=pending[index]!,parent=this.directory.owner(frame),container=parent&&includedScopes.get(parent.frameId);
          if(parent===null){pending.splice(index,1);continue;}
          if(!container){index++;continue;}
          pending.splice(index,1);progressed=true;
          if(includedScopes.size>=17){incomplete=true;continue;}
          // A frame inside a frame already read whole is within the scope; only one under the scoped element needs the check.
          if(container!==scoped||await this.frameWithinScope(context,container,frame))includedScopes.set(frame.frameId,await this.resolver.document(context,frame));
        }
        if(!progressed)break;
      }
      if(pending.some(frame=>{const parent=this.directory.owner(frame);return parent&&includedScopes.has(parent.frameId);}))incomplete=true;
    }
    for (const frame of this.directory.frames(page.pageId)) {
      if (scoped && !includedScopes.has(frame.frameId)) continue;
      const scopeNode=scoped?.frameId===frame.frameId?scoped.backendNodeId:undefined;
      try {
        const binding = this.directory.binding(frame, 1);
        const read = () => readAXSnapshot((method, params) => context.read(() => this.send(binding, method, params)), frame.frameId, scopeNode, undefined, query?.text, frame.frameId !== page.frameId, () => this.readonlyWorlds.context(binding));
        let result = await (frame.frameId === page.frameId ? this.whileDocumentStays(context, page, read) : read());
        // A committed document can precede an observable AX root. Refresh only
        // after a proven loading transition, using the existing deadline. Pages
        // with usable controls never acquire a global load/settle wait.
        if(!scoped&&frame.frameId===page.frameId&&!readAXControls(result.nodes).controls.length){
          const ready=await context.read(()=>this.send(binding,'Runtime.evaluate',{expression:'document.readyState',returnByValue:true,silent:true}));
          if(object(ready.result).value==='loading'){
            await this.waitForDocument(context,this.directory.loader(frame),page.pageId,undefined,parseDeadline(context));
            result=await readAXSnapshot((method,params)=>context.read(()=>this.send(binding,method,params)),frame.frameId,undefined,undefined,query?.text);
          }
        }
        incomplete ||= result.incomplete;
        const raw = array(result.nodes); visited += raw.length;
        if (frame.frameId === page.frameId) {
          const root = raw.find(node => object(node.role).value === "RootWebArea");
          if (root) {
            title = string(object(root.name).value).slice(0, 256);
            const location = string(object(array(root.properties).find(property => property.name === "url")?.value).value);
            if (location && location.length <= 1024) url = location;
          }
        }
        if (visited > 20_000) { incomplete = true; break; }
        // Observe reads each frame inside the scope itself, so a frame there does not leave this one incomplete.
        const projection = readAXControls(raw, scopeNode, true);
        if (!projection.foundScope) throw new EngineError("evidence_unavailable");
        incomplete ||= projection.incomplete;
        for (const {backendNodeId,view,held} of projection.controls) candidates.push({ view, held, binding: this.directory.binding(frame, backendNodeId), primary: result.primary.has(backendNodeId) });
      } catch(error) {
        if(scoped||context.cancellation)throw error;
        if(error instanceof EngineError&&error.code==='stale_target'){
          // A child committing during discovery invalidates its own results,
          // not the root document. Root identity must still be current.
          this.directory.binding(page,1);
          if(frame.frameId===page.frameId)throw error;
          incomplete=true;continue;
        }
        incomplete=true;readFailed=true;
      }
    }
    // D29/D4: controls the accessibility tree misses (script-driven clickables) and a layer covering the page.
    let cover: { text: string } | undefined;
    const coverIds = new Set<number>();
    if (!scoped && !readFailed) {
      try {
        const extras = await this.discoverPageExtras(context, page);
        const known = new Set(candidates.filter(item => item.binding.frameId === page.frameId).map(item => item.binding.backendNodeId));
        for (const item of [...extras.cover, ...extras.clickables]) {
          if (known.has(item.backendNodeId)) continue;
          known.add(item.backendNodeId);
          candidates.push({ view: { role: item.role, name: item.name, ...(item.checked === undefined ? {} : { checked: item.checked }) }, binding: this.directory.binding(page, item.backendNodeId), primary: false });
        }
        for (const item of extras.cover) coverIds.add(item.backendNodeId);
        if (extras.coverText !== undefined) cover = { text: extras.coverText };
        incomplete ||= extras.incomplete;
        // An embedded app's too, in the frames that show.
        await Promise.all(this.directory.frames(page.pageId).filter(frame => frame.frameId !== page.frameId).slice(0, FRAMES_ASKED).map(async frame => {
          try {
            if (!await this.frameShown(context, frame)) return;
            for (const item of (await this.discoverPageExtras(context, frame)).clickables) candidates.push({ view: { role: item.role, name: item.name, ...(item.checked === undefined ? {} : { checked: item.checked }) }, binding: this.directory.binding(frame, item.backendNodeId), primary: false });
          } catch (error) { if (context.cancellation) throw error; }
        }));
      } catch (error) { if (context.cancellation || error instanceof EngineError && error.code === "stale_target") throw error; }
    }
    const nodes: ReturnType<typeof readAXControls>["controls"][number]["view"][] = [];
    const bindings: NodeBinding[] = [];
    let outputLimited=false;
    const preview=(views:typeof nodes):EngineObservation=>({state:"incomplete",trust:"untrusted_page_content",scope:scoped?"target":"page",page,...(title===undefined?{}:{title}),...(url===undefined?{}:{url}),snapshotId:"s9007199254740991",expiredSnapshots:["s9007199254740991","s9007199254740991"],incompleteReason:"rendered_subset",nodes:views.map(view=>({...view,ref:"e9007199254740991"}))});
    if(!budget.fits(preview([])))throw new EngineError("output_budget");
    // Keep edit/search controls discoverable under a compact default budget. DOM
    // order is retained within each class; navigation-link chrome must not crowd
    // every field out of the initial state.
    // A dialog's controls come first: it covers the page and must be handled.
    const priority = (view: { role: string; context?: readonly { role: string }[] }, binding?: NodeBinding) => {
      if (view.context?.some(item => item.role === "dialog" || item.role === "alertdialog")) return -1;
      if (binding && binding.frameId === page.frameId && coverIds.has(binding.backendNodeId)) return -1;
      return ["textbox", "searchbox", "combobox", "spinbutton", "textarea", "listbox"].includes(view.role) ? 0
        : ["button", "checkbox", "radio", "switch", "slider", "tab"].includes(view.role) ? 1 : 2;
    };
    // Unnamed controls in a table row carry the row, so a model can choose one by ref without a screenshot.
    const unlabelled = candidates.filter(candidate => !candidate.view.name && !candidate.view.context?.some(item => item.role === "row")).slice(0, 24);
    await Promise.all(unlabelled.map(async candidate => {
      const row = await this.rowLabel(context, candidate.binding).catch((error: unknown) => { if (context.cancellation) throw error; return ""; });
      if (row) candidate.view = { ...candidate.view, context: [...(candidate.view.context ?? []), { role: "row", name: row }].slice(-3) };
    }));
    if (query) {
      // Text compares as names read (invisible characters dropped, whitespace collapsed, case ignored); a role finds its ARIA subclass roles.
      const roles = query.role ? rolesFor(query.role) : undefined;
      const matches = (view: typeof candidates[number]["view"]) => (!roles || roles.includes(view.role))
        && (query.text === undefined || [view.name, view.description ?? "", ...(view.context ?? []).map(item => item.name)].some(value => nameMatches(value, query.text!, false)));
      for (let index = candidates.length - 1; index >= 0; index--) if (!matches(candidates[index]!.view)) candidates.splice(index, 1);
    }
    candidates.sort((left, right) => priority(left.view, left.binding) - priority(right.view, right.binding) || Number(right.primary) - Number(left.primary));
    if (!this.personal) await showHeld(candidates, item => context.read(() => this.send(item.binding, "DOM.describeNode", { backendNodeId: item.binding.backendNodeId, depth: 0 })));
    context.checkpoint();
    const escapedBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(JSON.stringify(value))) - 2;
    let usedBytes = budget.bytes?.(preview([]));
    for (const { view: projected, binding } of candidates.slice(0, 512)) {
      try{this.directory.route(binding);}catch(error){
        if(scoped||binding.frameId===page.frameId)throw error;
        this.directory.binding(page,1);incomplete=true;continue;
      }
      const identity = recordMode ? { recordId: 'n' + createHash('sha256').update(JSON.stringify(binding)).digest('hex').slice(0, 32), kind: "control" as const } : {};
      const view = { ...identity, ...projected };
      // The encoded size of a list is the sum of its parts, so each control adds its own bytes and a comma.
      const nextBytes = usedBytes === undefined ? undefined : usedBytes + escapedBytes({ ...view, ref: "e9007199254740991" }) + (nodes.length ? 1 : 0);
      if(nextBytes===undefined?!budget.fits(preview([...nodes,view])):nextBytes>budget.maxBytes){outputLimited=true;continue;}
      usedBytes = nextBytes; nodes.push(view); bindings.push(binding);
    }
    context.checkpoint();
    this.directory.describe(page,{title,url});
    const published = this.directory.publish(bindings);
    // Frames still attaching, or an empty page whose document has not finished loading: say so, so an
    // early read is not mistaken for the page's content.
    this.prunePendingFrames();
    let loading = this.pendingFrames.size > 0 || this.pendingAttachments.size > 0;
    if (!loading && !scoped && nodes.length === 0) {
      try {
        const ready = await context.read(() => this.send(this.directory.binding(page, 1), 'Runtime.evaluate', { expression: 'document.readyState', returnByValue: true, silent: true }));
        loading = object(ready.result).value !== 'complete';
      } catch { /* the observation stands without the hint */ }
    }
    return { state: incomplete || nodes.length < candidates.length ? "incomplete" : "available", trust: "untrusted_page_content", scope: scoped ? "target" : "page",
      page, ...(title === undefined ? {} : { title }), ...(url === undefined ? {} : { url }), ...(cover ? { cover } : {}), ...(loading ? { loading: true as const } : {}),
      ...(scopeMatches.count > 1 ? { scopeMatches: scopeMatches.count } : {}),
      ...(outputLimited?{incompleteReason:"output_limit" as const}:readFailed?{incompleteReason:"evidence_unavailable" as const}:incomplete?{incompleteReason:"rendered_subset" as const}:nodes.length<candidates.length?{incompleteReason:"work_limit" as const}:{}),
      snapshotId: published.snapshotId, expiredSnapshots: published.expiredSnapshots,
      nodes: nodes.map((node, i) => ({ ...node, ref: published.refs[i]! })) };
  }
  /** The first other cell's text in the element's table row, as it reads; empty outside a row. */
  private async rowLabel(context: CommandContext, binding: NodeBinding): Promise<string> {
    const resolved = await context.read(() => this.send(binding, "DOM.resolveNode", { backendNodeId: binding.backendNodeId }));
    const objectId = string(object(resolved.object).objectId);
    if (!objectId) return "";
    try {
      const result = await context.read(() => this.send(binding, "Runtime.callFunctionOn", { objectId, functionDeclaration: ROW_LABEL_FUNCTION, returnByValue: true, silent: true }));
      return readableName(string(object(result.result).value)).slice(0, 120);
    } finally { void this.send(binding, "Runtime.releaseObject", { objectId }).catch(() => undefined); }
  }
  /** One bounded read-only page query. Role-less elements that act like buttons (pointer cursor, onclick or
   * tabindex, a visible label, no interactive child), and a fixed layer covering the viewport centre with its controls. */
  private async discoverPageExtras(context: CommandContext, page: EnginePageStamp): Promise<{
    clickables: UnlistedControl[]; cover: UnlistedControl[]; coverText?: string; incomplete: boolean }> {
    const binding = this.directory.binding(page, 1);
    const send = (method: string, params: Record<string, unknown>) => context.read(() => this.send(binding, method, params));
    const group = "newton-browser-discovery";
    try {
      const evaluated = object(await send("Runtime.evaluate", { expression: PAGE_EXTRAS_SCRIPT, returnByValue: false, silent: true, objectGroup: group }));
      const resultId = string(object(evaluated.result).objectId);
      if (!resultId) return { clickables: [], cover: [], incomplete: false };
      const fields = array(object(await send("Runtime.getProperties", { objectId: resultId, ownProperties: true })).result);
      const field = (name: string) => object(object(fields.find(item => item.name === name)).value);
      const elements = async (name: string, max: number) => {
        const listId = string(field(name).objectId);
        if (!listId) return [];
        const entries = array(object(await send("Runtime.getProperties", { objectId: listId, ownProperties: true })).result)
          .filter(item => /^[0-9]+$/u.test(string(item.name))).sort((a, b) => Number(a.name) - Number(b.name)).slice(0, max);
        const found = await Promise.all(entries.map(async entry => {
          const pair = array(object(await send("Runtime.getProperties", { objectId: string(object(entry.value).objectId), ownProperties: true })).result);
          const elementId = string(object(object(pair.find(item => item.name === "0")).value).objectId);
          const label = string(object(object(pair.find(item => item.name === "1")).value).value).slice(0, 120);
          if (!elementId || !label) return undefined;
          const node = object(object(await send("DOM.describeNode", { objectId: elementId })).node);
          const role = string(object(object(pair.find(item => item.name === "2")).value).value), checked = object(object(pair.find(item => item.name === "3")).value).value;
          return Number.isSafeInteger(node.backendNodeId) && Number(node.backendNodeId) > 0 ? { backendNodeId: Number(node.backendNodeId), name: label, role: role || "clickable", ...(typeof checked === "boolean" ? { checked } : {}) } : undefined;
        }));
        return found.filter(item => item !== undefined);
      };
      const coverTextValue = field("coverText").value;
      return { clickables: await elements("clickables", 24), cover: await elements("cover", 16),
        ...(typeof coverTextValue === "string" ? { coverText: coverTextValue.slice(0, 160) } : {}), incomplete: field("incomplete").value === true };
    } finally {
      await send("Runtime.releaseObjectGroup", { objectGroup: group }).catch(() => undefined);
    }
  }
  /** The focused element across frames and shadow roots: its control view and ref, whether :focus-visible matches,
   * and the computed outline and box shadow that draw a focus ring. No page script beyond these read-only queries. */
  async readFocus(context: CommandContext, page: EnginePageStamp, budgetValue: number | EngineObservationBudget): Promise<EngineObservation> {
    const budget = asObservationBudget(budgetValue);
    await this.renderHidden(context, page);
    if (this.pendingAttachments.size) await context.read(() => Promise.all([...this.pendingAttachments]));
    let binding: NodeBinding;
    try { binding = await this.focused(context, page, { editable: false, actionable: false, allowSensitive: true }); }
    catch (error) { if (error instanceof EngineError && error.code === "not_found") return { state: "available", trust: "untrusted_page_content", scope: "target", page, nodes: [], focus: { found: false } }; throw error; }
    const tree = await context.read(() => this.send(binding, "Accessibility.getPartialAXTree", { backendNodeId: binding.backendNodeId, fetchRelatives: false }));
    const raw = array(tree.nodes).find(node => node.backendDOMNodeId === binding.backendNodeId);
    const view = readAXControls(array(tree.nodes)).controls.find(item => item.backendNodeId === binding.backendNodeId)?.view
      ?? { role: string(object(raw?.role).value).slice(0, 80) || "generic", name: string(object(raw?.name).value).slice(0, 256) };
    const style = await this.onElement(context, binding, async objectId => {
      const result = await context.read(() => this.send(binding, "Runtime.callFunctionOn", { objectId, returnByValue: true, silent: true,
        functionDeclaration: "function(){const s=getComputedStyle(this);let visible=false;try{visible=this.matches(':focus-visible');}catch{}return {visible,style:s.outlineStyle,width:s.outlineWidth,color:s.outlineColor,offset:s.outlineOffset,shadow:s.boxShadow};}" }));
      const style = object(object(result.result).value);
      if (result.exceptionDetails || typeof style.visible !== "boolean") throw new EngineError("evidence_unavailable");
      return style;
    });
    const focus = { found: true, ...(binding.frameId !== page.frameId ? { inFrame: true } : {}), focusVisible: style.visible as boolean,
      outline: { style: string(style.style).slice(0, 40), width: string(style.width).slice(0, 40), color: string(style.color).slice(0, 80), offset: string(style.offset).slice(0, 40) },
      ...(string(style.shadow) && style.shadow !== "none" ? { boxShadow: string(style.shadow).slice(0, 200) } : {}) };
    const published = this.directory.publish([binding]);
    const observation: EngineObservation = { state: "available", trust: "untrusted_page_content", scope: "target", page, snapshotId: published.snapshotId, expiredSnapshots: published.expiredSnapshots, nodes: [{ ...view, ref: published.refs[0]! }], focus };
    if (!budget.fits(observation)) throw new EngineError("output_budget");
    return observation;
  }
  async readGeometry(context: CommandContext, page: EnginePageStamp, budgetValue: number | EngineObservationBudget, scope?: EngineTarget, point?: EngineCapturePoint): Promise<EngineObservation> {
    await this.renderHidden(context, page);
    const deps = { directory: this.directory, send: (binding: NodeBinding, method: string, params: RecordValue) => this.send(binding, method, params) };
    if (point) {
      const { control, hit } = await this.pressed(context, page, point), capture = this.captures.get(point.captureId)!;
      return readGeometry(context, page, budgetValue, control, true, deps, { hit, provenance: { pageId: page.pageId, documentGeneration: page.documentGeneration, ...point,
        viewport: { width: capture.spatial.width, height: capture.spatial.height }, clip: { ...capture.clip }, maskDisposition: capture.regions.length ? "mask_applied" : "mask_not_applicable" } });
    }
    const root = scope ? await this.resolver.resolve(context, page, scope) : await this.resolver.document(context, page);
    return readGeometry(context, page, budgetValue, root, scope !== undefined, deps);
  }
  async readRecords(context:CommandContext,page:EnginePageStamp,budget:EngineObservationBudget,shape:EngineRecordShape,scope?:EngineTarget,query?:EngineControlQuery):Promise<EngineObservation>{
    if(shape==='controls')return this.observe(context,page,budget,true,scope,query);
    await this.renderHidden(context,page);
    return readStructuredRecords(context,page,budget,shape,scope,{directory:this.directory,resolver:this.resolver,held:!this.personal,send:(binding,method,params)=>this.send(binding,method,params)},query);
  }
  async readDocument(context: CommandContext, page: EnginePageStamp, budgetValue: number | EngineObservationBudget, cursor?: string, scope?: EngineTarget): Promise<EngineObservation> {
    const budget=asObservationBudget(budgetValue);
    if (this.dialogOpen(page.pageId)) return this.observe(context, page, budget);
    if (!cursor) await this.renderHidden(context, page);
    for (const [id,snapshot] of this.documents) if(snapshot.expiresAt<=performance.now()) {this.documentBytes-=snapshot.bytes;this.documents.delete(id);}
    let snapshotId: string;
    let offset = 0;
    if (cursor) {
      const match = /^doc:(d[1-9][0-9]*):([0-9]+)$/u.exec(cursor);
      const snapshot = match ? this.documents.get(match[1]!) : undefined;
      if (!snapshot || snapshot.page.pageId !== page.pageId || snapshot.ownerGeneration !== page.documentGeneration) throw new EngineError("cursor_expired");
      try { this.directory.binding(snapshot.page,1); } catch { throw new EngineError("cursor_expired"); }
      try { for(const frame of snapshot.participants??[])this.directory.binding(frame,1); } catch { throw new EngineError('cursor_expired'); }
      snapshotId = match![1]!; offset = Number(match![2]);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > snapshot.text.length) throw new EngineError("cursor_expired");
    } else {
      const read = await this.readScopeText(context, page, scope);
      page = read.page;
      const { root, participants, scopeMatches, text, complete } = read;
      snapshotId = `d${this.nextDocumentSnapshot++}`;
      const bytes = Buffer.byteLength(text, "utf8");
      this.documents.set(snapshotId, { page: {pageId:root.pageId,frameId:root.frameId,documentGeneration:root.documentGeneration},participants, ownerGeneration: page.documentGeneration, text, bytes, complete, expiresAt:performance.now()+DOCUMENT_TTL_MS, ...(scopeMatches.count>1?{scopeMatches:scopeMatches.count}:{}), ...(read.excluded?{scopeHidden:true}:{}) });
      this.documentBytes += bytes;
      while (this.documents.size > 8 || this.documentBytes > DOCUMENT_CACHE_BYTES) {
        const oldest = this.documents.keys().next().value!;
        this.documentBytes -= this.documents.get(oldest)!.bytes; this.documents.delete(oldest);
      }
    }
    const snapshot = this.documents.get(snapshotId)!;
    return documentChunk(snapshot.text, snapshot.page, snapshotId, offset, budget, snapshot.complete, snapshot.scopeMatches, snapshot.scopeHidden);
  }
  /** The scope's (or the page's) redacted text with the frames inside it, as a document read takes it. */
  private async readScopeText(context: CommandContext, page: EnginePageStamp, scope?: EngineTarget): Promise<{ page: EnginePageStamp; root: NodeBinding; participants: EnginePageStamp[]; scopeMatches: { count: number }; excluded: boolean; text: string; complete: boolean }> {
    let root: NodeBinding;
    let extracted: Awaited<ReturnType<PageExecutor['readBoundText']>>;
    // A read scope that matches several containers reads the first; the result says how many matched.
    const scopeMatches:{count:number;candidates:NodeBinding[]}={count:0,candidates:[]};
    for (;;) {
      context.checkpoint();
      scopeMatches.count=0;scopeMatches.candidates=[];
      root = scope ? await this.resolver.resolve(context,page,scope,scopeMatches) : await this.resolver.document(context,page);
      extracted = await this.readBoundText(context,root,DOCUMENT_WORK_CHARS,DOCUMENT_WORK_NODES,scope!==undefined);
      // A scope that matches several containers reads the first one that renders: a checkout keeps a hidden
      // phone-layout copy of its order summary before the desktop one.
      for(const candidate of scopeMatches.candidates.slice(1)){
        if(!extracted.excluded||extracted.loading)break;
        const next=await this.readBoundText(context,candidate,DOCUMENT_WORK_CHARS,DOCUMENT_WORK_NODES,true);
        if(!next.excluded){root=candidate;extracted=next;}
      }
      if (!extracted.loading) break;
      // A committed but still-parsing document is not a complete empty page.
      // Wake on its actual lifecycle/DOM transition; never cache that prefix.
      await this.waitForCondition(context,context.deadline);
      page = this.directory.stamp(page.pageId);
    }
    this.directory.binding(page, 1);
    const participants:EnginePageStamp[]=[];
    {
      const included=new Map<string,NodeBinding>([[root.frameId,root]]);
      let remainingNodes=DOCUMENT_WORK_NODES-(extracted.visited??DOCUMENT_WORK_NODES);
      const pending=this.directory.frames(page.pageId).filter(frame=>frame.frameId!==root.frameId);
      for(let pass=0;pass<16&&pending.length;pass++){
        let progressed=false;
        for(let index=0;index<pending.length;){
          const frame=pending[index]!,parent=this.directory.owner(frame),container=parent&&included.get(parent.frameId);
          if(parent===null){pending.splice(index,1);if(!scope)extracted.truncated=true;continue;}
          if(!container){index++;continue;}
          pending.splice(index,1);progressed=true;
          if(participants.length>=16||remainingNodes<=0||extracted.text.length>=DOCUMENT_WORK_CHARS){extracted.truncated=true;continue;}
          let child:NodeBinding;
          try{
            if(!await this.frameWithinScope(context,container,frame,container===root&&scope!==undefined))continue;
            child=await this.resolver.document(context,frame);
          }catch(error){
            // A frame replaced while it is read (an ad reloading) leaves the read incomplete, not failed.
            if(!(error instanceof EngineError)||!['stale_target','search_incomplete','read_failed','evidence_unavailable'].includes(error.code))throw error;
            extracted.truncated=true;continue;
          }
          const marker='\n[Embedded frame]\n';
          if(DOCUMENT_WORK_CHARS-extracted.text.length<=marker.length){extracted.truncated=true;continue;}
          const content=await this.readBoundText(context,child,DOCUMENT_WORK_CHARS-extracted.text.length-marker.length,remainingNodes,false);
          remainingNodes-=content.visited??remainingNodes;
          extracted.text+=marker+content.text;
          extracted.truncated ||= content.truncated||content.loading===true;
          participants.push(frame);included.set(frame.frameId,child);
        }
        if(!progressed)break;
      }
      if(pending.some(frame=>{const parent=this.directory.owner(frame);return parent&&included.has(parent.frameId);}))extracted.truncated=true;
      for(const frame of participants)this.directory.binding(frame,1);
    }
    const redacted = extracted.text;
    const text = boundDocumentUtf8(redacted, DOCUMENT_CACHE_BYTES);
    return { page, root, participants, scopeMatches, excluded: extracted.excluded === true, text, complete: !extracted.truncated && text.length === redacted.length };
  }
  /** The scope's current text for a watch: the same redacted read as a document read, with no snapshot kept. */
  async readText(context: CommandContext, page: EnginePageStamp, scope?: EngineTarget): Promise<EngineObservation> {
    await this.renderHidden(context, page);
    const read = await this.readScopeText(context, page, scope);
    return { state: read.complete ? "available" : "incomplete", trust: "untrusted_page_content", scope: "document", page: read.page, nodes: [], text: read.text, complete: read.complete,
      ...(read.scopeMatches.count > 1 ? { scopeMatches: read.scopeMatches.count } : {}), ...(read.excluded ? { scopeHidden: true as const } : {}) };
  }
  private async frameWithinScope(context:CommandContext,container:NodeBinding,frame:EnginePageStamp,useThis=true,preferMain=true):Promise<boolean>{
    const owner=await context.read(()=>this.send(container,'DOM.getFrameOwner',{frameId:frame.frameId}));
    const root=await context.read(()=>this.send(container,'DOM.resolveNode',{backendNodeId:container.backendNodeId}));
    const rootId=string(object(root.object).objectId);let childId='';
    try{
      const child=await context.read(()=>this.send(container,'DOM.resolveNode',{backendNodeId:Number(owner.backendNodeId)}));
      childId=string(object(child.object).objectId);
      if(!rootId||!childId)throw new EngineError('evidence_unavailable');
      // Both objects resolve in our isolated world. Native assignedNodes() is read-only,
      // but Chromium's debug side-effect checker rejects it when examining slot fallback.
      const result=await context.read(()=>this.send(container,'Runtime.callFunctionOn',{objectId:rootId,functionDeclaration:FRAME_SCOPE_FUNCTION,arguments:[{objectId:childId},{value:useThis},{value:preferMain}],returnByValue:true,silent:true}));
      const value=object(result.result).value;
      if(result.exceptionDetails||typeof value!=='boolean')throw new EngineError('evidence_unavailable');
      this.directory.route(container);return value;
    }finally{for(const objectId of [rootId,childId])if(objectId)void this.send(container,'Runtime.releaseObject',{objectId}).catch(()=>undefined);}
  }
  private async readBoundText(context:CommandContext,binding:NodeBinding,maxChars:number,maxNodes:number,useThis:boolean,preferMain=true,matchText?:string):Promise<{text:string;truncated:boolean;loading?:boolean;visited?:number;matched?:boolean;characters?:number;excluded?:boolean}> {
    return this.onElement(context, binding, async (objectId, objectGroup) => {
      // Page JS cannot see closed shadow roots; resolve them natively so their text is read.
      const closed=await this.closedRoots(context,binding,objectId,maxNodes,objectGroup);
      const result=await context.read(()=>this.send(binding,"Runtime.callFunctionOn",{objectId,functionDeclaration:DOCUMENT_READ_FUNCTION,arguments:[{value:maxChars},{value:maxNodes},{value:useThis},{value:matchText===undefined},{value:preferMain},{value:matchText??null},closed.mapId?{objectId:closed.mapId}:{value:null}],returnByValue:true,silent:true}));
      if(result.exceptionDetails)throw new EngineError("evidence_unavailable");
      this.directory.route(binding);
      let read=object(object(result.result).value);
      if(closed.incomplete&&read.truncated===false)read={...read,truncated:true};
      if(typeof read.text!=="string"||typeof read.truncated!=="boolean")throw new EngineError("evidence_unavailable");
      if(matchText!==undefined&&!read.loading&&typeof read.matched!=='boolean'&&!(read.text===''&&!read.truncated))throw new EngineError('evidence_unavailable');
      return {text:read.text,truncated:read.truncated,...(typeof read.matched==='boolean'?{matched:read.matched}:{}),...(Number.isSafeInteger(read.characters)&&Number(read.characters)>=0?{characters:Number(read.characters)}:{}),...(Number.isSafeInteger(read.visited)&&Number(read.visited)>=0?{visited:Number(read.visited)}:{}),...(read.loading===true?{loading:true}:{}),...(read.excluded===true?{excluded:true}:{})};
    }, "evidence_unavailable");
  }
  /** Maps host → closed shadow root for this binding's document, in the reading world.
   * Native CSS search pierces every author shadow root, so the top-level children of all roots
   * (:host > *) outnumber those of the open roots page JS reaches exactly when closed roots
   * exist. Only then are those children fetched; each one's root node is its closed root. */
  private async closedRoots(context:CommandContext,binding:NodeBinding,objectId:string,maxNodes:number,objectGroup:string):Promise<{mapId?:string;incomplete:boolean}>{
    const open=await context.read(()=>this.send(binding,'Runtime.callFunctionOn',{objectId,functionDeclaration:OPEN_SHADOW_CHILDREN_FUNCTION,arguments:[{value:maxNodes}],returnByValue:true,silent:true}));
    const openCount=Number(object(open.result).value);
    if(open.exceptionDetails||!Number.isSafeInteger(openCount))throw new EngineError('evidence_unavailable');
    if(openCount<0)return {incomplete:true};
    await context.read(()=>this.send(binding,'DOM.getDocument',{depth:0}));
    let searchId='';
    try{
      const search=await context.read(()=>this.send(binding,'DOM.performSearch',{query:':host > *',includeUserAgentShadowDOM:false}));
      searchId=string(search.searchId);const total=Number(search.resultCount);
      if(!searchId||!Number.isSafeInteger(total)||total<0)throw new EngineError('evidence_unavailable');
      // Same-process child frames are searched too, so more results do not by themselves prove a closed root.
      if(total<=openCount)return {incomplete:false};
      const fetched=Math.min(total,CLOSED_CHILD_LIMIT);
      const found=await context.read(()=>this.send(binding,'DOM.getSearchResults',{searchId,fromIndex:0,toIndex:fetched}));
      const nodes:{objectId:string}[]=[];
      for(const nodeId of Array.isArray(found.nodeIds)?found.nodeIds:[]){
        const resolved=string(object(object(await context.read(()=>this.send(binding,'DOM.resolveNode',{nodeId,objectGroup}))).object).objectId);
        if(resolved)nodes.push({objectId:resolved});
      }
      const map=await context.read(()=>this.send(binding,'Runtime.callFunctionOn',{objectId,functionDeclaration:'function(...nodes){const map=new Map();for(const node of nodes){const root=node.getRootNode();if(root instanceof ShadowRoot&&root.mode==="closed")map.set(root.host,root);}return map;}',arguments:nodes,silent:true}));
      const mapId=string(object(map.result).objectId);
      if(map.exceptionDetails||!mapId)throw new EngineError('evidence_unavailable');
      return {mapId,incomplete:total>fetched};
    }finally{if(searchId)void this.send(binding,'DOM.discardSearchResults',{searchId}).catch(()=>undefined);}
  }
  /** The picture an action asked for: the page it led to, once loaded or 2 s on, with its finite transitions finished. */
  async screenshotAfterAction(context: CommandContext, page: EnginePageStamp, view: EngineView = {}): Promise<EngineObservation> {
    this.localField = undefined; this.localFileNames = undefined;
    // A document that starts loading while the page finishes its transitions is what the action led to: again on that one.
    for (let round = 0; round < 3; round++) {
      page = await this.awaitCommittedNavigation(context, page) ?? page;
      if (this.dialogOpen(page.pageId)) break;
      if (this.leaving(page.pageId)) return this.pendingNavigationView(page);
      await this.arrived(context, page);
      const root = this.directory.binding(this.directory.stamp(page.pageId), 1);
      // An infinite animation never finishes; a hidden page finishes none, so the wait has its own bound.
      await context.read(() => this.send(root, "Runtime.evaluate", { awaitPromise: true, returnByValue: true, silent: true,
        expression: "Promise.race([new Promise(done=>setTimeout(done,500)),new Promise(done=>setTimeout(done,16)).then(()=>Promise.allSettled(document.getAnimations().filter(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished)))]).then(()=>true)" })).catch((error: unknown) => { if (context.cancellation) throw error; });
      if (!this.pendingNavigations.has(page.pageId) && this.directory.stamp(page.pageId).documentGeneration === page.documentGeneration) break;
    }
    let observation: EngineObservation;
    try { observation = await this.screenshot(context, page, ACTION_SCREENSHOT_BYTES, view); } finally { this.arriving = false; this.seenSince = true; }
    const opened = this.actionPages.get(context);
    if (!opened || observation.state !== "available" && observation.state !== "incomplete") return observation;
    const inventory = this.directory.inventory(), current = inventory.find(item => item.pageId === page.pageId);
    const newPages = inventory.filter(item => !opened.has(item.pageId)).slice(0, 8).map(item => ({ ...item, ...(item.title ? { title: item.title.slice(0, 128) } : {}), ...(item.url ? { url: item.url.slice(0, 256) } : {}) }));
    return { ...observation, page, ...(current?.title ? { title: current.title.slice(0, 256) } : {}), ...(current?.url ? { url: current.url.slice(0, 1024) } : {}), ...(newPages.length ? { newPages } : {}) };
  }
  async arrive(context: CommandContext, page: EnginePageStamp, capMs?: number): Promise<{ page: EnginePageStamp; coming: boolean }> {
    for (let round = 0; this.commandFrom && performance.now() - this.lastInputAt < ARRIVE_MS && round < 3; round++) {
      page = await this.awaitCommittedNavigation(context, page) ?? page;
      if (this.dialogOpen(page.pageId) || this.leaving(page.pageId)) break;
      await this.arrived(context, page, capMs);
      const current = this.directory.stamp(page.pageId);
      if (current.documentGeneration === page.documentGeneration) break;
      page = current;
    }
    const coming = this.arriving; this.arriving = false; this.seenSince = true;
    return { page, coming };
  }
  /** Waits for what the command set off: its document, what the page then fetches from its own site, and work the page
   * shows as going on. Only what was pressed or filled is worth the whole time: shops never stop calling their own site
   * after a load, and some pages are marked busy for good, so a new page or a scroll is given a moment, as are frames,
   * other companies' servers and marks. */
  private async arrived(context: CommandContext, page: EnginePageStamp, capMs = ARRIVE_MS): Promise<void> {
    // Once for each command and document: a page that never ends its requests holds one answer up, not every one after it.
    const command = `${this.commandFrom} ${page.pageId} ${page.documentGeneration}`;
    if (this.arrivedCommand === command) return;
    this.arrivedCommand = command; this.arriving = true;
    // What the caller waited for is there: a page that goes on loading other things holds the answer up no longer.
    const from = performance.now(), until = Math.min(from + (this.awaited ? AWAITED_MS : capMs), context.deadline - 2_000), since = this.commandFrom;
    const fresh = this.commandDocument?.pageId !== page.pageId || this.commandDocument.documentGeneration !== page.documentGeneration;
    const loader = this.directory.loader(page);
    let parsed: number | undefined;
    for (let calm = 0; performance.now() < until;) {
      // The page took another document meanwhile: whoever waits goes on with that one, as a new page. Measured as the old one, a
      // dot that pulses on it for good held the answer up for all of ARRIVE_MS.
      if (this.directory.stamp(page.pageId).documentGeneration !== page.documentGeneration) return;
      if (fresh && this.lifecycle.get(loader)?.has("DOMContentLoaded")) parsed ??= performance.now();
      if (performance.now() - (fresh ? parsed ?? Infinity : this.pressing ? Infinity : from) >= MOMENT_MS) return;
      const waited = performance.now() - from, fetching = this.requests.openSince(page.pageId, since);
      let busy = fetching === "own" || fetching === "other" && waited < 1_000;
      if (!busy) busy = await this.pageLoading(context, page) && (waited < 2_000 || this.pendingNavigations.has(page.pageId) || await this.loadingDocument(context, page));
      if (!busy) {
        // One answer often sets off the next request, or is drawn a moment later.
        if (this.requests.begunSince(page.pageId, since) && ++calm < 3) { await this.waitForCondition(context, context.deadline, 40); continue; }
        const work = await this.atWork(context, page, fresh ? undefined : performance.now() - since);
        busy = work === "turning" || work === "marked" && waited < MOMENT_MS && (fresh || this.requests.begunSince(page.pageId, since));
        if (!busy) { this.arriving = false; return; }
      }
      calm = 0;
      await this.waitForCondition(context, context.deadline, 60);
    }
  }
  /** Whether a frame in sight shows work going on: something that began to turn within `turning` milliseconds, on a page
   * that was there before, or a part marked busy. */
  private async atWork(context: CommandContext, page: EnginePageStamp, turning: number | undefined): Promise<"turning" | "marked" | undefined> {
    const asked = this.directory.frames(page.pageId).slice(0, FRAMES_ASKED).map(async frame => {
      const binding = this.directory.binding(frame, 1), contextId = await this.readonlyWorlds.context(binding);
      const reply = await this.connection.wire.send("Runtime.evaluate", { expression: pulseExpression(-1, 0, turning), contextId, awaitPromise: true, returnByValue: true, silent: true }, this.directory.route(binding));
      const pulse = object(object(reply.result).value) as Partial<FramePulse>;
      return pulse.small === true ? undefined : turning !== undefined && pulse.running === true ? "turning" : pulse.working === true ? "marked" : undefined;
    });
    const found = asked.map(one => one.catch(() => undefined));
    return context.read(() => Promise.race([Promise.all(found).then(all => all.includes("turning") ? "turning" as const : all.find(Boolean)), new Promise<undefined>(resolve => { setTimeout(resolve, 500); })]));
  }
  async screenshot(context: CommandContext, page: EnginePageStamp, budgetValue: number | EngineObservationBudget, rawOptions: unknown): Promise<EngineObservation> {
    await this.front(page);
    // Storefronts attach and drop third-party frames for seconds after a load. Masks are only proven against a still
    // frame set, which the capture checks itself: a page that changed it meanwhile is waited for and taken again.
    const capture=async(observed:boolean)=>{
      for(let attempt=0;;attempt++){
        if(attempt||this.freshFrames()||this.pendingAttachments.size)await this.frameQuiet(context);
        const frames=this.lastFrameChange;
        try{return await this.captureScreenshot(context,page,budgetValue,rawOptions,false,observed);}
        catch(error){
          // A frame that left while it was asked fails its own way.
          const left=this.lastFrameChange!==frames&&(frameLeft(error)||error instanceof EngineError&&error.code==='evidence_unavailable')&&this.directory.stamp(page.pageId).documentGeneration===page.documentGeneration;
          const phase=left?'frame_churn':error instanceof EngineError?error.phase:undefined;
          if(phase!=='frame_churn'&&phase!=='geometry'||context.cancellation)throw error;
          if(attempt>=6||context.deadline-performance.now()<FRAME_QUIET_MS*3){
            if(phase==='geometry')throw new EngineError('stale_target',undefined,'the page kept scrolling or resizing during capture; retry may help');
            const pending=this.freshFrames()+this.pendingAttachments.size;
            throw new EngineError('evidence_unavailable',undefined,pending
              ?`${pending} frame(s) still loading, so password masks could not be proven; retry after the page settles`
              :'frames kept attaching or detaching during capture, so masks could not be proven; retry may help');
          }
        }
      }
    };
    if(this.connection.ownsBrowser||object(rawOptions).fullPage!==true&&object(rawOptions).clip===undefined)return capture(false);
    return this.withPaintedSurface(context,page,capture);
  }
  /** A hidden borrowed tab paints only while observed: run read under a tiny screencast so its captures show the live page. */
  private async withPaintedSurface<T>(context: CommandContext, page: EnginePageStamp, read: (observed: boolean) => Promise<T>): Promise<T> {
    const root=this.directory.binding(page,1);
    const visibility=await context.read(()=>this.send(root,'Runtime.evaluate',{expression:'document.visibilityState',returnByValue:true,silent:true}));
    if(object(visibility.result).value!=='hidden')return read(false);
    if(this.captureObservations.has(page.pageId))throw new EngineError('evidence_unavailable');
    const route=this.directory.route(root);
    this.captureObservations.add(page.pageId);
    // Tiny native observations keep hidden surfaces capturable. Do not acknowledge
    // frames: Chromium's in-flight bound prevents an ongoing image stream.
    const started=Promise.resolve().then(()=>this.connection.wire.send('Page.startScreencast',{format:'png',maxWidth:1,maxHeight:1},route));
    try{await context.read(()=>started);return await read(true);}
    finally{
      // Await late start completion even after cancellation, then stop on the exact
      // original route. Keep ownership until cleanup settles to prevent late-stop races.
      const stop=()=>this.connection.wire.send('Page.stopScreencast',{},route);
      const cleanup=started.then(stop,stop).then(()=>undefined).catch(error=>{
        this.fault=error;void this.close().catch(()=>undefined);throw error;
      }).finally(()=>this.captureObservations.delete(page.pageId));
      void cleanup.catch(()=>undefined);
      await context.read(()=>cleanup);
    }
  }
  private async captureScreenshot(context: CommandContext, page: EnginePageStamp, budgetValue: number | EngineObservationBudget, rawOptions: unknown, recaptured: boolean, observed = false): Promise<EngineObservation> {
    const budget=asObservationBudget(budgetValue),maxBytes=budget.maxBytes;
    if (this.dialogOpen(page.pageId)) return this.observe(context, page, budget);
    const options = rawOptions && typeof rawOptions === "object" && !Array.isArray(rawOptions) ? rawOptions as Record<string, unknown> : {};
    const zones = Array.isArray(options.sensitiveZones) ? options.sensitiveZones : [];
    if(this.pendingAttachments.size)await context.read(()=>Promise.all([...this.pendingAttachments]));
    if(this.freshFrames())throw new EngineError('evidence_unavailable','frame_churn');
    const root = this.directory.binding(page, 1);
    const spatial = await this.captureSpatialState(context, root);
    const viewport = { width: spatial.width, height: spatial.height };
    const rawClip = object(options.clip);
    let defaultClip={ x: spatial.pageX, y: spatial.pageY, width: viewport.width, height: viewport.height };
    if(options.fullPage===true&&options.clip===undefined){
      const metrics=await context.read(()=>this.send(root,'Page.getLayoutMetrics',{}));
      const content=object(metrics.cssContentSize??metrics.contentSize);
      if(!finiteNumber(content.x)||!finiteNumber(content.y)||!finiteNumber(content.width)||!finiteNumber(content.height)||content.width<=0||content.height<=0)throw new EngineError('evidence_unavailable');
      defaultClip={x:content.x,y:content.y,width:content.width,height:content.height};
    }
    const clip = finiteNumber(rawClip.x) && finiteNumber(rawClip.y) && finiteNumber(rawClip.width) && finiteNumber(rawClip.height)
      ? { x: Number(rawClip.x), y: Number(rawClip.y), width: Number(rawClip.width), height: Number(rawClip.height) }
      : defaultClip;
    // What is not on screen comes out blank unless the capture reaches beyond the viewport. That resizes the page, and app
    // shells relayout for it (toolbars drop buttons), so click_at points from it miss: only where it is needed.
    const beyondViewport=clip.x<spatial.pageX||clip.y<spatial.pageY||clip.x+clip.width>spatial.pageX+viewport.width||clip.y+clip.height>spatial.pageY+viewport.height;
    if(clip.width*clip.height*spatial.deviceScaleFactor**2>MAX_RASTER_PIXELS)throw new EngineError('output_budget');
    const scale = typeof options.scale === "number" && options.scale >= 0.1 && options.scale < 1 ? options.scale : 1;
    const collectRegions=async()=>{
    const regions: { x: number; y: number; width: number; height: number }[] = [], framed: NodeBinding[] = [];
    for (const target of zones) {
      const binding = await this.resolver.resolve(context, page, target as EngineTarget);
      if (binding.frameId !== page.frameId) { framed.push(binding); continue; }
      const facts = await this.resolver.inspect(context, binding, { editable: false, allowSensitive: true });
      if (!facts.bbox) throw new EngineError("evidence_unavailable");
      regions.push({...facts.bbox,x:facts.bbox.x+spatial.pageX-spatial.offsetX,y:facts.bbox.y+spatial.pageY-spatial.offsetY});
    }
    // Only fields and frames inside what is captured count; the clip is in document coordinates.
    const discovered=await nativeSensitiveRegions(context,this.directory,this.readonlyWorlds,this.connection.wire,page,{x:clip.x-spatial.pageX+spatial.offsetX,y:clip.y-spatial.pageY+spatial.offsetY,width:clip.width,height:clip.height},framed);
      for(const region of discovered.regions){
        const mapped={x:region.x+spatial.pageX-spatial.offsetX,y:region.y+spatial.pageY-spatial.offsetY,width:region.width,height:region.height};
        if(!regions.some(existing=>existing.x===mapped.x&&existing.y===mapped.y&&existing.width===mapped.width&&existing.height===mapped.height))regions.push(mapped);
        if(regions.length>32)throw new EngineError('work_limit');
      }
    // How many frames left counts too: one that came and went between the two searches was seen by neither.
    return {regions,frames:discovered.frames,left:this.directory.framesLeft(page.pageId)};
    };
    const collected=await collectRegions(),regions=collected.regions;
    const shoot=(format:'png'|'jpeg',quality?:number)=>context.read(()=>this.send(root,"Page.captureScreenshot",{
      format, ...(quality===undefined?{}:{quality}), fromSurface: true, captureBeyondViewport: beyondViewport,
      // One image pixel per CSS pixel (or `scale` of one), so click_at takes positions in the image.
      clip: captureClip(clip, spatial, scale),
    }));
    // Said, not waited for: a page that loads for long still gets its picture, marked as maybe unfinished.
    const unfinished = this.pageLoading(context, page);
    void unfinished.catch(() => undefined);
    const result = await shoot("png").catch((error: unknown) => { if (replyTooLarge(error)) return undefined; throw error; });
    // Read while the picture is encoded, so its controls are the ones it shows; the checks below refuse a page that moved.
    const marked = this.markControls(context, page, `c${this.nextCapture}`);
    void marked.catch(() => undefined);
    const loading = await unfinished || this.arriving, data = result ? string(result.data) : "";
    if (result && !data) throw new EngineError("evidence_unavailable");
    let masked: ReturnType<typeof maskCapturedPng> | undefined;
    if (data) { try { masked = maskCapturedPng(data, clip, regions); } catch { throw new EngineError("evidence_unavailable"); } }
    // The ID is published only once the capture's checks below pass; a recapture takes it instead.
    const captureId = `c${this.nextCapture}`;
    const provenance = (disposition: "mask_applied" | "mask_not_applicable") => ({ pageId: page.pageId, documentGeneration: page.documentGeneration, captureId, viewport, clip, ...(scale === 1 ? {} : { scale }), maskDisposition: disposition });
    let observation: EngineObservation | undefined;
    if (masked && Buffer.byteLength(masked.base64, "utf8") <= maxBytes) {
      observation = { state: "available", trust: "untrusted_page_content", scope: "page", nodes: [], imageData: masked.base64, mimeType: "image/png", ...(loading ? { loading: true as const } : {}),
        provenance: provenance(masked.appliedRegions > 0 ? "mask_applied" : "mask_not_applicable") };
      if (!budget.fits(observation)) observation = undefined;
    }
    // A JPEG cannot be masked here, so a capture with a sensitive field in it stays a PNG or is refused.
    if (!observation && (masked ? masked.appliedRegions > 0 : regions.length > 0)) throw new EngineError("output_budget", undefined, "A password or payment field is in view, so the capture must stay a lossless masked PNG, which does not fit; capture a smaller clip.");
    const maskedImage = masked?.base64, banded = masked ? undefined : await this.bandedTiles(context, root, clip, spatial, beyondViewport, regions, scale);
    let digests = banded;
    const tiles = (): TileDigests => digests ??= pngTileDigests(maskedImage!);
    if (!observation) {
      for (const quality of JPEG_QUALITIES) {
        const jpeg = string((await shoot("jpeg", quality)).data);
        if (!jpeg) throw new EngineError("evidence_unavailable");
        if (Buffer.byteLength(jpeg, "utf8") > maxBytes) continue;
        const candidate: EngineObservation = { state: "available", trust: "untrusted_page_content", scope: "page", nodes: [], imageData: jpeg, mimeType: "image/jpeg", ...(loading ? { loading: true as const } : {}), provenance: provenance("mask_not_applicable") };
        if (budget.fits(candidate)) { observation = candidate; break; }
      }
      if (!observation) throw new EngineError("output_budget");
    }
    this.directory.route(root);
    const again=collectRegions();
    void again.catch(()=>undefined);
    if(!sameCaptureSpatial(spatial,await this.captureSpatialState(context,root))){
      // Native full-page capture can change scrollbar geometry. Discard its pixels
      // and rebuild all evidence once, sharing the original cancellation/deadline.
      if(beyondViewport&&!recaptured&&!this.pendingAttachments.size&&!this.freshFrames()){
        const after=await again;
        if(!this.pendingAttachments.size&&!this.freshFrames()&&JSON.stringify(collected.frames)===JSON.stringify(after.frames)&&collected.left===after.left)return this.captureScreenshot(context,page,budget,rawOptions,true,observed);
      }
      // Its last messages would take node ids from the capture that follows.
      await again.catch(()=>undefined);
      throw new EngineError('stale_target','geometry');
    }
    if(this.pendingAttachments.size||this.freshFrames()||JSON.stringify(collected)!==JSON.stringify(await again))throw new EngineError('stale_target','frame_churn');
    this.nextCapture++;
    await marked;
    this.captures.set(captureId, {
      captureBeyondViewport:beyondViewport,
      ...(observed?{observedSurface:true}:{}),
      pageId: page.pageId,
      documentGeneration: page.documentGeneration,
      clip,
      spatial,
      regions,
      tiles,
      scale,
      clipped: options.clip !== undefined,
    });
    while (this.captures.size > 32) this.captures.delete(this.captures.keys().next().value!);
    return observation;
  }
  /** Refuses input on a page of another store or account than these, from now on. */
  keepTo(accounts: readonly SessionAccount[]): void {
    const unavailable = (error: unknown): undefined => { if (error instanceof EngineError && !["not_found", "ambiguous", "search_incomplete", "stale_target", "stale_ref"].includes(error.code)) throw error; return undefined; };
    this.account = new SessionAccountGuard(accounts, {
      page: pageId => this.directory.inventory().find(item => item.pageId === pageId) ?? {},
      find: async (context, page, target) => {
        const found: { count: number; candidates: NodeBinding[] } = { count: 0, candidates: [] };
        await this.resolver.resolve(context, page, target, found).catch(unavailable);
        return found.candidates;
      },
      words: (context, binding) => this.onElement(context, binding, async objectId => {
        const reply = await context.read(() => this.send(binding, "Runtime.callFunctionOn", { objectId, functionDeclaration: SHOWN_WORDS, returnByValue: true, silent: true }));
        return (object(reply.result).value ?? undefined) as (ShownWords & { visible: boolean }) | undefined;
      }).catch((error: unknown) => { if (context.cancellation) throw error; return undefined; }),
      pressed: async (context, page, action) => action.kind === "click_at" ? (await this.pressed(context, page, action).catch(unavailable))?.control
        : "target" in action && action.target ? this.resolver.resolve(context, page, action.target).catch(unavailable) : undefined,
      asksSignIn: async (context, page) => {
        const binding = this.directory.binding(page, 1), contextId = await context.read(() => this.readonlyWorlds.context(binding));
        return object((await context.read(() => this.send(binding, "Runtime.evaluate", { expression: ASKS_SIGN_IN, contextId, returnByValue: true, silent: true }))).result).value === true;
      },
    });
  }
  /** The page the session is on, for opening it again. */
  whereabouts(): { pageId: string; url?: string } | undefined {
    try { const { pageId } = this.directory.stamp(), url = this.directory.inventory().find(item => item.pageId === pageId)?.url; return { pageId, ...(url ? { url } : {}) }; }
    catch { return undefined; }
  }
  /** The hosts the page's embedded frames come from, with those frames. */
  embeddedHosts(): Map<string, EnginePageStamp[]> {
    const hosts = new Map<string, EnginePageStamp[]>();
    try {
      const page = this.directory.stamp();
      for (const frame of this.directory.frames(page.pageId)) {
        const origin = frame.frameId === page.frameId ? undefined : this.frameOrigins.get(frame.frameId);
        if (!origin) continue;
        const { hostname } = new URL(origin), known = hosts.get(hostname);
        if (known) known.push(frame); else hosts.set(hostname, [frame]);
      }
    } catch { /* no page to ask */ }
    return hosts;
  }
  /** Whether one of these frames, and each frame around it, is there to be seen and used: not a hidden or tiny helper. A
   * frame that was not is looked at again ever more rarely. */
  async framesShown(frames: readonly EnginePageStamp[]): Promise<boolean> {
    const context = new CommandContext(FRAME_LOOK_MS);
    try {
      for (const frame of frames.slice(0, 8)) {
        const key = `${frame.frameId}:${frame.documentGeneration}`, looks = (this.frameLooks.get(key) ?? 0) + 1;
        this.frameLooks.set(key, looks);
        if (this.frameLooks.size > 256) this.frameLooks.delete(this.frameLooks.keys().next().value!);
        if ((looks & (looks - 1)) === 0 && await this.frameShown(context, frame)) return true;
      }
    } catch { /* the page is changing: the next call looks again */ } finally { context.dispose(); }
    return false;
  }
  private async frameShown(context: CommandContext, frame: EnginePageStamp): Promise<boolean> {
    for (let inner = frame, depth = 0; depth < 8; depth++) {
      const outer = this.directory.owner(inner);
      if (!outer) return outer === undefined;
      const { frameId } = inner, base = this.directory.binding(outer, 1);
      const owner = await context.read(() => this.send(base, "DOM.getFrameOwner", { frameId }));
      const shown = await this.onElement(context, this.directory.binding(outer, Number(owner.backendNodeId)), async objectId => object((await context.read(() => this.send(base, "Runtime.callFunctionOn", { objectId, returnByValue: true, silent: true,
        functionDeclaration: "function(){const r=this.getBoundingClientRect();return r.width>=100&&r.height>=100&&r.right+scrollX>0&&r.bottom+scrollY>0&&this.checkVisibility({visibilityProperty:true,opacityProperty:true});}" }))).result).value);
      if (shown !== true) return false;
      inner = outer;
    }
    return false;
  }
  /** Whether a field on the page holds something typed that closing it would lose. False when the page cannot say. */
  async unsaved(): Promise<boolean> {
    const page = this.bindPage();
    // A page that asks something answers nothing else; what it asks may be about work of its own.
    if (this.dialogOpen(page.pageId)) return true;
    const answers = await Promise.all(this.directory.frames(page.pageId).slice(0, 16).map(async frame => {
      const binding = this.directory.binding(frame, 1);
      const reply = await this.connection.wire.send("Runtime.evaluate", { contextId: await this.readonlyWorlds.context(binding), returnByValue: true, silent: true,
        expression: "[...document.querySelectorAll('input,textarea')].some(field=>!['hidden','submit','button','reset','image','checkbox','radio','search'].includes(field.type)&&field.value!==field.defaultValue&&field.value!=='')" }, this.directory.route(binding));
      return object(reply.result).value === true;
    }).map(answer => Promise.race([answer, new Promise<false>(resolve => { setTimeout(() => resolve(false), 2_000).unref?.(); })]).catch(() => false)));
    return answers.includes(true);
  }
  async close(): Promise<void> {
    this.closed = true; this.unsubscribe?.(); this.live.close(); this.diagnostics.close(); this.requests.clear();
    for(const pending of this.pageAttachments.values())pending.controller.abort();
    for(const pending of this.routeAttachments.values())pending.abort();this.routeAttachments.clear();
    this.pageAttachments.clear();this.attachingPages.clear();
    this.readonlyWorlds.clear();
    this.documents.clear(); this.documentBytes = 0; this.captures.clear(); this.pointerDocuments.clear(); this.viewportFrames.clear();this.domRevisions.clear();
    // Runtime closure is independent of held cleanup acknowledgements.
    await this.connection.close();
    this.suspendedInputs.clear(); this.dialogs.clear(); this.dialogWaiters.clear();
  }
  private async attach(pageId: string, route: string, isPage: boolean, parentFrameId?: string, signal?:AbortSignal, waiting = false): Promise<void> {
    const send=async(method:string,params:RecordValue={})=>{
      if(signal?.aborted)throw new EngineError('unknown_page');
      const sent=this.connection.wire.send(method,params,route);
      if(!signal)return sent;
      let abort!:()=>void;
      const aborted=new Promise<never>((_,reject)=>{abort=()=>reject(new EngineError('unknown_page'));signal.addEventListener('abort',abort,{once:true});});
      void sent.catch(()=>undefined);
      try{return await Promise.race([sent,aborted]);}
      finally{signal.removeEventListener('abort',abort);}
    };
    this.directory.registerRoute(route);
    if (parentFrameId) this.routeParents.set(route, parentFrameId);
    this.directory.addPage(pageId); this.routes.set(route, pageId);
    // A paused frame starts once its domains (network recording among them) are on, or when attaching fails.
    try { await this.enable(route, isPage, send); }
    finally { if (waiting) void this.connection.wire.send("Runtime.runIfWaitingForDebugger", {}, route).catch(() => undefined); }
    const tree = await send("Page.getFrameTree");
    if(this.routes.get(route)!==pageId)return;
    const frameTree = object(tree.frameTree);
    if (!isPage && parentFrameId && !object(frameTree.frame).parentId) frameTree.frame = { ...object(frameTree.frame), parentId: parentFrameId };
    if (isPage || object(frameTree.frame).parentId) this.frameTree(pageId, frameTree, route);
  }
  private async enable(route: string, isPage: boolean, send: (method: string, params?: RecordValue) => Promise<RecordValue>): Promise<void> {
    await send("Page.enable");
    await send("DOM.enable");
    await send("Accessibility.enable");
    // Enabling the domain (without any highlight/inspect command) also requests
    // unbuffered debugger input in Chromium. This prevents hidden mouse moves
    // from waiting for the renderer's five-second animation-frame fallback.
    await send("Overlay.enable");
    await send("Page.setLifecycleEventsEnabled", { enabled: true });
    if (isPage && this.timezone) await send("Emulation.setTimezoneOverride", { timezoneId: this.timezone });
    // A background tab of the operator's browser runs no frames: animation frames, CSS animations and an embedded
    // frame's first paint wait for it to be shown (an app frame stays blank, an upload queue stalls). While the session
    // holds the tab it renders as shown, without being activated; Chrome drops this when the debugger detaches.
    // An adapter without the method leaves the tab hidden, and reads fall back to renderHidden.
    if (isPage && this.connection.borrowedTab) await send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => undefined);
    if (this.connection.borrowedTab) await send("Page.addScriptToEvaluateOnNewDocument", { source: LEAVES_QUIETLY, worldName: "newton-browser-read" }).catch(() => undefined);
    if (isPage) await this.live.attachPage(route, send);
    await this.diagnostics.attachRoute(send);
    await send("Target.setAutoAttach", this.autoAttach());
  }
  private frame(pageId: string, frame: RecordValue, route: string): void {
    const frameId = string(frame.id); const loaderId = string(frame.loaderId);
    if (!frameId || !loaderId) return;
    try { const url = new URL(string(frame.url)); if (/^https?:$/u.test(url.protocol)) { this.frameOrigins.delete(frameId); this.frameOrigins.set(frameId, url.origin); } } catch { /* about:blank and other local documents have no origin */ }
    while (this.frameOrigins.size > 256) this.frameOrigins.delete(this.frameOrigins.keys().next().value!);
    const parentId = string(frame.parentId) || this.routeParents.get(route) || "";
    try { this.directory.navigate(pageId, { frameId, loaderId, route, url:string(frame.url), ...(parentId ? { parentId } : {}) }); }
    catch (error) {
      // An ad-heavy page can hold well over a hundred cross-site frames at once. Frames past the directory's bound are
      // left out of reads, which say so (incomplete); the session itself keeps working.
      if (!(error instanceof EngineError && error.code === "work_limit" && parentId)) throw error;
      this.degraded = true;
    }
    this.pendingFrames.delete(frameId); this.loadingFrames.delete(frameId);
  }
  /** Pending frames still in their first moment. One that is slower shows nothing yet, so it holds up neither an action
   * nor a picture: a document it gets while the picture is taken changes the frame set, and the picture is taken again. */
  private freshFrames(): number {
    this.prunePendingFrames();
    const since = performance.now() - SETTLE_MS;
    return [...this.pendingFrames.values()].filter(({ seen }) => seen > since).length;
  }
  /** Chrome loads a document into a frame that has none yet: just attached, or out of view until now. */
  private frameLoads(pageId: string | undefined, frameId: string): void {
    if (!pageId || !frameId || this.directory.isMain(pageId, frameId) || !this.pendingFrames.has(frameId) && this.directory.frames(pageId).some(frame => frame.frameId === frameId)) return;
    if (!this.pendingFrames.has(frameId)) this.pendingFrames.set(frameId, { seen: performance.now(), pageId });
    this.loadingFrames.add(frameId);
  }
  /** Wait, within the command budget, until no frame has changed for FRAME_QUIET_MS and none is attaching. Frames that
   * go on changing leave no such moment: then until just after a change, when the next one is furthest away. */
  private async frameQuiet(context: CommandContext): Promise<void> {
    const from=performance.now();
    for(let seen=this.lastFrameChange;;){
      context.checkpoint();
      const coming=this.freshFrames()||this.pendingAttachments.size;
      const wait=Math.max(coming?50:0,this.lastFrameChange+FRAME_QUIET_MS-performance.now());
      if(wait<=0||context.deadline-performance.now()<wait+FRAME_QUIET_MS)return;
      if(!coming&&performance.now()-from>FRAME_CHURN_MS&&this.lastFrameChange!==seen)return;
      if(!coming)seen=this.lastFrameChange;
      await this.waitForCondition(context,context.deadline,Math.min(wait,100));
    }
  }
  /** A frame that has not committed within ten seconds is treated as abandoned; one that loads nothing is not waited for. */
  private prunePendingFrames(): void {
    const now = performance.now();
    for (const [frameId, { seen }] of this.pendingFrames) {
      const loads = this.loadingFrames.has(frameId);
      if (seen >= now - (loads ? 10_000 : FRAME_QUIET_MS)) continue;
      this.pendingFrames.delete(frameId); this.loadingFrames.delete(frameId);
      if (loads) this.degraded = true;
    }
  }
  private frameTree(pageId: string, tree: RecordValue, route: string): void {
    this.frame(pageId, object(tree.frame), route);
    for (const child of array(tree.childFrames)) this.frameTree(pageId, child, route);
  }
  private send(binding: NodeBinding, method: string, params: RecordValue): Promise<RecordValue> {
    if (this.closed) throw new EngineError("session_closed");
    if (this.fault) throw new EngineError("evidence_unavailable");
    if(method==='DOM.resolveNode')return this.readonlyWorlds.context(binding).then(executionContextId=>{
      if(this.closed)throw new EngineError('session_closed');
      return this.connection.wire.send(method,{...params,executionContextId},this.directory.route(binding));
    });
    const operation = this.connection.wire.send(method, params, this.directory.route(binding));
    if (method.startsWith("Input.")) { this.entered = true; this.inputs++; }
    if (params.type === "mouseMoved" || method === "DOM.focus") this.gentle++;
    if (params.type === "mouseMoved") this.pointer = { pageId: binding.pageId, meant: this.pointing === "hover" || this.pointing === "move" };
    if (method.startsWith("Input.") || method.startsWith("Page.navigate") || method === "Page.reload") this.lastInputAt = performance.now();
    return method.startsWith("Input.") || method === "DOM.focus" || method === "DOM.scrollIntoViewIfNeeded" || method === 'DOM.setFileInputFiles' || ["Page.navigate", "Page.reload", "Page.navigateToHistoryEntry"].includes(method)
      ? this.dialogAware(operation, binding.pageId) : operation;
  }
  /** Runs `work` with a script handle on an element. Handles made from it join its group (the browser hands the group on);
   * `work` names the group for any other. One message lets go of them all: a page with hundreds of closed widgets once
   * sent one for each, and what the page was asked next was refused. */
  private async onElement<T>(context: CommandContext, binding: NodeBinding, work: (objectId: string, objectGroup: string) => Promise<T>, missing: EngineErrorCode = "stale_target"): Promise<T> {
    const objectGroup = `newton-element-${++this.elementGroups}`;
    try {
      const objectId = string(object((await context.read(() => this.send(binding, "DOM.resolveNode", { backendNodeId: binding.backendNodeId, objectGroup }))).object).objectId);
      if (!objectId) throw new EngineError(missing);
      return await work(objectId, objectGroup);
    } finally { void Promise.resolve().then(() => this.send(binding, "Runtime.releaseObjectGroup", { objectGroup })).catch(() => undefined); }
  }
  private elementGroups = 0;
  private async dialogAware<T>(operation: Promise<T>, pageId: string): Promise<T> {
    let wake!: (openedPage: string) => void;
    const opened = new Promise<never>((_resolve, reject) => {
      wake = openedPage => { if (openedPage === pageId) reject(new EngineError("dialog_opened")); };
      this.dialogWaiters.add(wake);
      if (this.dialogOpen(pageId)) wake(pageId);
    });
    try { return await Promise.race([operation, opened]); }
    finally { this.dialogWaiters.delete(wake); }
  }
  private async clear(binding: NodeBinding, context: CommandContext): Promise<void> {
    await this.selectAll(context, binding);
    await this.deleteSelection(context, binding);
  }
  private async deleteSelection(context: CommandContext, binding: NodeBinding): Promise<void> { await this.key(context, binding, "Backspace"); }
  private async verifyHit(context: CommandContext, binding: NodeBinding, x: number, y: number): Promise<void> {
    await this.onElement(context, binding, async objectId => {
      const result = await context.read(() => this.send(binding, "Runtime.callFunctionOn", {
        objectId, functionDeclaration: HIT_TARGET,
        arguments: [{ value: x }, { value: y }], returnByValue: true, silent: true,
      }));
      const value = object(result.result).value;
      if (typeof value === "string" && value) throw new EngineError("target_covered", undefined, value);
      if (value !== true) throw new EngineError("target_moved", undefined, "The element is not under its own middle point (it is moving, or drawn outside its box); retry once it settles.");
    });
  }
  private async pointerPoint(context: CommandContext, binding: NodeBinding): Promise<{ x: number; y: number }> {
    const geometry = await context.read(() => this.send(binding, "DOM.getContentQuads", { backendNodeId: binding.backendNodeId }));
    const quads = geometry.quads;
    if (!Array.isArray(quads) || !quads.length || !quads.every(quad => Array.isArray(quad) && quad.length === 8 && quad.every(finiteNumber))) throw new EngineError("evidence_unavailable");
    // One for each line of its text.
    const line = quads.length > 1 ? (await this.resolver.inspect(context, binding, { editable: false, pointer: true })).line : undefined;
    const quad = line ? [line.x, line.y, line.x + line.width, line.y, line.x + line.width, line.y + line.height, line.x, line.y + line.height]
      : (quads as number[][]).find(item => Math.abs((item[2]! - item[0]!) * (item[5]! - item[1]!) - (item[4]! - item[0]!) * (item[3]! - item[1]!)) >= 1) ?? quads[0] as number[];
    let x = (quad[0]! + quad[2]! + quad[4]! + quad[6]!) / 4;
    let y = (quad[1]! + quad[3]! + quad[5]! + quad[7]!) / 4;
    // A zero-size control is drawn and hit by its children; aim at the middle of the part of them that shows.
    if (Math.abs((quad[2]! - quad[0]!) * (quad[5]! - quad[1]!) - (quad[4]! - quad[0]!) * (quad[3]! - quad[1]!)) < 1) {
      await this.onElement(context, binding, async drawnId => {
        const box = object(object((await context.read(() => this.send(binding, "Runtime.callFunctionOn", { objectId: drawnId,
          functionDeclaration: `function(){const b=(${DRAWN_BOX})(this),l=Math.max(b.left,0),t=Math.max(b.top,0),r=Math.min(b.left+b.width,innerWidth),u=Math.min(b.top+b.height,innerHeight);return r>l&&u>t?{left:l,top:t,width:r-l,height:u-t}:b;}`, returnByValue: true, silent: true }))).result).value);
        if (!finiteNumber(box.left) || !finiteNumber(box.top) || !finiteNumber(box.width) || !finiteNumber(box.height) || !box.width || !box.height) throw new EngineError("target_not_editable");
        x = box.left + box.width / 2; y = box.top + box.height / 2;
      });
    }
    const scroll = await context.read(() => this.send(binding,"Runtime.evaluate",{expression:"({x:scrollX,y:scrollY})",returnByValue:true,silent:true}));
    const offset = object(object(scroll.result).value);
    if(!finiteNumber(offset.x)||!finiteNumber(offset.y))throw new EngineError("evidence_unavailable");
    const documentPoint = {x:Math.round(x+offset.x),y:Math.round(y+offset.y)};
    // Quads and native input use viewport coordinates. This DOM hit-test method
    // takes document coordinates in the CDP route's root document instead.
    // On a scrolled page Chrome maps these document coordinates onto a fixed or sticky element's wrong spot (the page
    // under it, or no node at all), so a miss here is settled by the page-side check at the viewport point.
    let hit: RecordValue = {};
    try { hit = await context.read(() => this.send(binding, "DOM.getNodeForLocation", { ...documentPoint, includeUserAgentShadowDOM: false })); }
    catch (error) { if (context.cancellation) throw error; }
    if (hit.backendNodeId !== binding.backendNodeId) {
      await this.onElement(context, binding, async (objectId, objectGroup) => {
        let hitId: string | undefined;
        if (Number.isSafeInteger(hit.backendNodeId)) {
          const hitNode = await context.read(() => this.send(binding, "DOM.resolveNode", { backendNodeId: hit.backendNodeId, objectGroup })).catch(() => ({} as RecordValue));
          hitId = string(object(hitNode.object).objectId);
        }
        // The browser's hit node is the target when it is inside it in the flat tree (shadow roots and slots included);
        // otherwise the page-side check decides, as for verifyHit.
        const contains = await context.read(() => this.send(binding, "Runtime.callFunctionOn", { objectId, functionDeclaration: `function(node,x,y){if(!this.isConnected)return false;for(let item=node,depth=0;item&&depth<256;depth++){if(item===this)return true;item=item.assignedSlot||item.parentNode||item.host;}return (${HIT_TARGET}).call(this,x,y);}`, arguments: [hitId ? { objectId: hitId } : { value: null }, { value: x }, { value: y }], returnByValue: true, silent: true }));
        const value = object(contains.result).value;
        if (typeof value === "string" && value) throw new EngineError("target_covered", undefined, value);
        if (value !== true) throw new EngineError("target_moved");
      }, "target_moved");
    }
    return { x, y };
  }
  /** One pointer gesture from target to `to`. Chrome intercepts a native HTML5 drag so its drop
   * can be delivered at the destination; a mouse-driven drag simply follows the moves and release. */
  private async drag(context: CommandContext, page: EnginePageStamp, action: EngineDrag): Promise<EnginePostcondition> {
    const source = await this.locate(context, page, action.target);
    const destination = await this.locate(context, page, action.to);
    // The gesture runs on one input route, so both ends must be in the same document.
    const route = this.directory.route(source);
    if (this.directory.route(destination) !== route) throw new EngineError("unsupported_structure");
    await this.preparePointerDocument(context, source);
    context.ensureInputCapacity(2);
    for (const binding of [destination, source]) {
      const facts = await this.resolver.inspect(context, binding, { editable: false, pointer: true });
      if (facts.pointerInView === false) await context.scroll(() => this.send(binding, "DOM.scrollIntoViewIfNeeded", { backendNodeId: binding.backendNodeId }));
    }
    const points: { x: number; y: number }[] = [];
    for (const binding of [source, destination]) {
      const facts = await this.resolver.inspect(context, binding, { editable: false, pointer: true });
      const box = facts.line ?? facts.bbox;
      if (!facts.pointerInView || !box || box.width <= 0 || box.height <= 0) throw new EngineError("target_not_editable");
      await this.verifyHit(context, binding, box.x + box.width / 2, box.y + box.height / 2);
      points.push(await this.pointerPoint(context, binding));
    }
    await this.dragAlong(context, source, points);
    if (action.waitFor) return this.waitFor(context, page, action.waitFor);
    return { state: "not_requested" };
  }
  private async dragPath(context: CommandContext, page: EnginePageStamp, action: EngineDragPath): Promise<EnginePostcondition> {
    const points: { binding: NodeBinding; x: number; y: number }[] = [];
    for (const [index, { x, y }] of action.path.entries()) {
      // What is pressed must be as it was in the screenshot; the pointer only passes over the rest.
      const at = await this.capturePoint(context, page, { captureId: action.captureId, x, y }, undefined, !index);
      points.push(await this.framePoint(context, this.directory.binding(page, 1), at.x, at.y));
    }
    const { binding } = points[0]!, route = this.directory.route(binding);
    if (points.some(point => this.directory.route(point.binding) !== route)) throw new EngineError("unsupported_structure", undefined, "The path leaves the embedded frame it starts in; keep all its points inside one frame.");
    const hit = await this.pointHit(context, page, points[0]!);
    if (hit) this.stepFacts = { hit };
    await this.dragAlong(context, binding, points);
    if (action.waitFor) return this.waitFor(context, page, action.waitFor);
    return { state: "not_requested" };
  }
  private async dragAlong(context: CommandContext, source: NodeBinding, path: readonly { x: number; y: number }[]): Promise<void> {
    const route = this.directory.route(source);
    let data: Record<string, unknown> | undefined;
    let wake: (() => void) | undefined;
    const unsubscribe = this.connection.wire.onEvent(event => {
      if (event.method === "Input.dragIntercepted" && (event.sessionId ?? "") === route) { data = object(event.params.data); wake?.(); }
    });
    try {
      await context.read(() => this.send(source, "Input.setInterceptDrags", { enabled: true }));
      await this.input!.drag(source, path, async () => {
        if (!data) await new Promise<void>(resolve => { wake = resolve; setTimeout(resolve, 250); });
        return data;
      });
    } finally {
      unsubscribe();
      void this.send(source, "Input.setInterceptDrags", { enabled: false }).catch(() => undefined);
    }
  }
  /** Closes a page the session's first one opened. Its last question (unsaved changes) shows as a dialog, and it stays. */
  private async closePage(context: CommandContext, page: EnginePageStamp): Promise<EnginePostcondition> {
    if (page.pageId === this.connection.rootTargetId) throw new EngineError("invalid_arguments", undefined, "This is the session's first page: browser.session.stop closes it. To close another, give its pageId from browser.pages.list as command.pageId.");
    const gone = () => !this.directory.inventory().some(item => item.pageId === page.pageId);
    await context.input(() => this.connection.wire.send("Target.closeTarget", { targetId: page.pageId }));
    for (const until = performance.now() + 2_000; !gone() && performance.now() < until && !this.dialogOpen(page.pageId);) await this.waitForCondition(context, Math.min(context.deadline, until), 100).catch(() => undefined);
    context.checkpoint();
    return { state: gone() ? "met" : "not_met", kind: "visible" };
  }
  private pressedDeps(context: CommandContext): PressedDeps {
    return { directory: this.directory, send: (binding, method, params) => this.send(binding, method, params), world: binding => this.readonlyWorlds.context(binding),
      near: binding => this.nearText(context, binding), origin: frameId => this.frameOrigins.get(frameId) };
  }
  /** What a click_at at this point would press now, found as the click finds it and refused as it would be. Sends no
   * input, so a control that left the view is named where it is. */
  private async pressed(context: CommandContext, page: EnginePageStamp, point: EngineCapturePoint): Promise<Pressed> {
    const from = this.markedFrom(page, point);
    const marked = from && await this.findMarked(context, page, point.captureId, from, false).catch((error: unknown) => { if (context.cancellation) throw error; return undefined; });
    if (marked && !("lost" in marked) && (!marked.inView || marked.covered)) return pressedMark(context, page, marked.node, point.captureId, this.pressedDeps(context));
    const at = marked && !("lost" in marked) ? marked : await this.capturePoint(context, page, point, marked?.lost);
    return pressedAt(context, page, at.x, at.y, this.pressedDeps(context));
  }
  /** Refuses a click whose point is not on the control it was made for. */
  private expect(expected: NodeBinding, { control, hit }: Pressed): void {
    if (control.frameId === expected.frameId && control.documentGeneration === expected.documentGeneration && control.backendNodeId === expected.backendNodeId) return;
    const what = hit.name || hit.near;
    throw new EngineError("stale_target", undefined, `The point is on another control now than expectedRef names: ${hit.role}${what ? ` ${JSON.stringify(what)}` : " without a name"}. It was not pressed; look again.`);
  }
  private async clickAt(context: CommandContext, page: EnginePageStamp, action: EngineClickAt): Promise<EnginePostcondition> {
    const expected = action.expectedRef === undefined ? undefined : this.directory.resolve(action.expectedRef, page.pageId);
    const named = expected && await this.pressed(context, page, action);
    if (named) this.expect(expected, named);
    // A move presses nothing: where the control it was on has changed, been covered or left, it goes to the point itself.
    const presses = action.kind !== "move";
    const marked = await this.markedPoint(context, page, action).catch((error: unknown) => {
      // The control the click was made for no longer takes it, which is for whoever made it to look at.
      if (expected && error instanceof EngineError && error.code === "target_covered") throw new EngineError("stale_target", undefined, `The control expectedRef names is covered by ${error.detail} now. It was not pressed; look again.`);
      if (presses || context.cancellation || !(error instanceof EngineError)) throw error;
      return undefined;
    });
    const at = marked && !("lost" in marked) ? { ...marked.point, clip: marked.clip } : await this.capturePoint(context, page, action, marked?.lost, presses);
    let point = await this.framePoint(context, this.directory.binding(page, 1), at.x, at.y);
    // Name what is under the point before input changes it, so a point in the wrong frame of reference shows.
    const hit = named ? { ...named.hit, ref: action.expectedRef! } : await this.pointHit(context, page, point);
    this.stepFacts = { ...(hit ? { hit } : {}), ...(at.clip ? { clip: at.clip } : {}), ...(marked && !("lost" in marked) && marked.point.moved ? { followed: true as const } : {}) };
    const starts = this.navigationStarts; this.lastNavigation = undefined;
    const move = () => context.input(() => this.send(point.binding, "Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y, button: "none", clickCount: 0 }));
    await move();
    let place: { x: number; y: number } = at;
    if (presses && marked && !("lost" in marked)) {
      // The pointer arriving can move the control (a hover effect, late content); go after it before anything is pressed.
      for (let tries = 0; ; tries++) {
        const now = await this.findMarked(context, page, action.captureId, marked.from, true);
        if (now && !("lost" in now) && now.inView && !now.covered && Math.abs(now.x - place.x) < 1 && Math.abs(now.y - place.y) < 1) break;
        if (tries >= 3) throw new EngineError("target_moved", undefined, "The control at this point moved each time the pointer reached it.");
        place = await marked.again();
        point = await this.framePoint(context, this.directory.binding(page, 1), place.x, place.y);
        this.stepFacts = { ...this.stepFacts, followed: true as const };
        await move();
      }
    }
    // The pointer can also bring another control up under it.
    if (expected) this.expect(expected, await pressedAt(context, page, place.x, place.y, this.pressedDeps(context)));
    if (action.kind === "click_at") await this.clicking(context, point.binding, () => this.input!.click(point.binding, point.x, point.y, action, async () => {
      // A repeat lands only in the document that took the first click.
      if (this.directory.stamp(page.pageId).documentGeneration !== page.documentGeneration) throw new EngineError("target_moved");
    }));
    if (action.kind === "click_at" && !action.waitFor) await this.noteNavigation(context, point.binding, starts);
    if (action.waitFor) return this.waitFor(context, page, action.waitFor);
    return { state: "not_requested" };
  }
  /** A click on this page started loading a document since `starts`: say so in its step receipt. The page asks for one from
   * the click's handler, or from a task or frame that set off, so a click has started none once the page drew a frame
   * after it. A page too busy to draw, or hidden, gets NAVIGATION_GRACE_MS. */
  private async noteNavigation(context: CommandContext, binding: NodeBinding, starts: number): Promise<void> {
    const deadline = performance.now() + NAVIGATION_GRACE_MS, { pageId } = binding;
    let drawn = false, asked = false;
    const draw = () => { if (asked) return; asked = true; void (async () => this.send(binding, "Runtime.evaluate", { expression: "new Promise(done=>requestAnimationFrame(()=>setTimeout(done)))", awaitPromise: true, silent: true }))()
      .then(() => { drawn = true; this.wakeConditions(); }, () => undefined); };
    // Chrome's started-loading event names no address and can come before the one that does.
    const address = () => this.lastNavigation?.top ? this.pendingNavigations.get(pageId) ?? this.lastNavigation.url : this.lastNavigation?.url;
    let last: typeof this.lastNavigation;
    for (;;) {
      if (this.navigationStarts === starts) draw();
      while ((this.navigationStarts === starts ? !drawn : !address()) && performance.now() < deadline) {
        try { await this.waitForCondition(context, deadline, NAVIGATION_GRACE_MS); }
        catch (error) { if (error instanceof EngineError && error.code === "timed_out") break; throw error; }
      }
      last = this.lastNavigation;
      if (this.navigationStarts === starts || !last || last.pageId !== pageId) return;
      if (last.top) break;
      // A frame nobody sees (a tracker's, mostly) is not where the click led; a shop's click often starts one just before the page's own.
      const { frameId } = last, seen = this.navigationStarts, frame = this.directory.frames(pageId).find(item => item.frameId === frameId);
      const shown = frame && await this.frameShown(context, frame).catch(() => true);
      if (this.navigationStarts !== seen && this.lastNavigation?.top) continue;
      if (shown) break;
      starts = seen;
      if (performance.now() >= deadline || drawn && this.navigationStarts === seen) return;
    }
    // A frame's is told without its query, where an embedded app carries its keys.
    const url = last.top ? address()?.slice(0, 256) : /^https?:[^?#]+/u.exec(last.url ?? "")?.[0];
    this.stepFacts = { ...this.stepFacts, navigation: { state: "started", ...(url ? { url } : {}), ...(last.top ? {} : { inFrame: true as const }) } };
  }
  /** The element under a frame point, named as an observation names it: the innermost control around the hit node
   * (else the first named node), its ref when it already has one, and the frame's origin when inside an embedded
   * frame. Best effort: undefined when the page does not say. Untrusted page content. */
  private async pointHit(context: CommandContext, page: EnginePageStamp, point: { binding: NodeBinding; x: number; y: number }): Promise<EngineStepFacts["hit"]> {
    try {
      const scroll = object(object((await context.read(() => this.send(point.binding, "Runtime.evaluate", { expression: "({x:scrollX,y:scrollY})", returnByValue: true, silent: true }))).result).value);
      if (!finiteNumber(scroll.x) || !finiteNumber(scroll.y)) return undefined;
      const found = await context.read(() => this.send(point.binding, "DOM.getNodeForLocation", { x: Math.round(point.x + Number(scroll.x)), y: Math.round(point.y + Number(scroll.y)), includeUserAgentShadowDOM: false }));
      if (!Number.isSafeInteger(found.backendNodeId)) return undefined;
      const frameId = string(found.frameId) || point.binding.frameId;
      const frame = this.directory.frames(page.pageId).find(item => item.frameId === frameId);
      if (!frame) return undefined;
      const binding = this.directory.binding(frame, Number(found.backendNodeId));
      const nodes = array((await context.read(() => this.send(binding, "Accessibility.getPartialAXTree", { backendNodeId: binding.backendNodeId, fetchRelatives: true }))).nodes);
      const byId = new Map(nodes.map(node => [string(node.nodeId), node]));
      let named: RecordValue | undefined, control: RecordValue | undefined;
      let node = nodes.find(item => item.backendDOMNodeId === binding.backendNodeId);
      for (let depth = 0; node && depth < 24 && !control; depth++, node = byId.get(string(node.parentId))) {
        if (node.ignored === true) continue;
        if (HIT_CONTROL_ROLES.has(string(object(node.role).value))) control = node;
        else if (!named && string(object(node.name).value).trim()) named = node;
      }
      const chosen = control ?? named ?? nodes.find(item => item.backendDOMNodeId === binding.backendNodeId);
      if (!chosen) return undefined;
      const backendNodeId = Number(chosen.backendDOMNodeId);
      const ref = Number.isSafeInteger(backendNodeId) ? this.directory.knownRef(this.directory.binding(frame, backendNodeId)) : undefined;
      const origin = frameId !== page.frameId ? this.frameOrigins.get(frameId) : undefined;
      const name = string(object(chosen.name).value).replace(/\s+/gu, " ").trim().slice(0, 120);
      const near = name || !Number.isSafeInteger(backendNodeId) ? "" : await this.nearText(context, this.directory.binding(frame, backendNodeId));
      return { role: string(object(chosen.role).value).slice(0, 80) || "generic", name, ...(near ? { near } : {}),
        ...(ref ? { ref } : {}), ...(origin ? { frame: origin } : {}) };
    } catch (error) { if (context.cancellation) throw error; return undefined; }
  }
  private nearText(context: CommandContext, binding: NodeBinding): Promise<string> {
    return this.onElement(context, binding, async objectId =>
      string(object((await context.read(() => this.send(binding, "Runtime.callFunctionOn", { objectId, functionDeclaration: NEAR_TEXT, returnByValue: true, silent: true }))).result).value).slice(0, 80));
  }
  /** The page is still loading: a document navigation pending, a frame attaching, or a frame whose document is not
   * complete. A frame that fired load is complete without asking; at most 32 others are asked. */
  private async pageLoading(context: CommandContext, page: EnginePageStamp): Promise<boolean> {
    this.prunePendingFrames();
    if (this.pendingNavigations.has(page.pageId) || this.pendingFrames.size || this.pendingAttachments.size) return true;
    let asked = 0;
    for (const frame of this.directory.frames(page.pageId)) {
      try {
        if (this.lifecycle.get(this.directory.loader(frame))?.has("load")) continue;
        if (++asked > 32) break;
        const binding = this.directory.binding(frame, 1);
        const contextId = await context.read(() => this.readonlyWorlds.context(binding));
        const ready = await context.read(() => this.connection.wire.send("Runtime.evaluate", { expression: "document.readyState", contextId, returnByValue: true, silent: true }, this.directory.route(binding)));
        if (object(ready.result).value !== "complete") return true;
      } catch (error) { if (context.cancellation) throw error; }
    }
    return false;
  }
  /** The click_at tiles of a capture too large for one reply, read in bands of whole tiles that each fit. */
  private async bandedTiles(context: CommandContext, root: NodeBinding, clip: CaptureRecord["clip"], spatial: CaptureSpatialState, beyondViewport: boolean, regions: CaptureRecord["regions"], scale = 1): Promise<TileDigests> {
    // Whole tiles of the image per band: its rows are image pixels, its clip CSS pixels.
    const imageRows = Math.max(32, Math.floor(PNG_BAND_BYTES / (Math.ceil(clip.width * scale) * 4) / 32) * 32);
    const rows = imageRows / scale;
    const bands: TileDigests[] = [];
    for (let top = 0; top < clip.height; top += rows) {
      const band = { x: clip.x, y: clip.y + top, width: clip.width, height: Math.min(rows, clip.height - top) };
      const shot = await context.read(() => this.send(root, "Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: beyondViewport, clip: captureClip(band, spatial, scale) }));
      const data = string(shot.data);
      if (!data) throw new EngineError("evidence_unavailable");
      try { bands.push(pngTileDigests(maskCapturedPng(data, band, regions).base64)); } catch { throw new EngineError("evidence_unavailable"); }
    }
    try { return stackTileDigests(bands); } catch { throw new EngineError("evidence_unavailable"); }
  }
  /** Records which controls a capture shows, in every frame, for points read from it later. Best effort: a frame that does
   * not answer soon has no marks, and a point in it is checked by its pixels. */
  private async markControls(context: CommandContext, page: EnginePageStamp, captureId: string): Promise<void> {
    const expression = markExpression(captureId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const marking = Promise.allSettled(this.directory.frames(page.pageId).slice(0, 32).map(async frame => {
      const binding = this.directory.binding(frame, 1);
      await this.send(binding, "Runtime.evaluate", { expression, contextId: await this.readonlyWorlds.context(binding), returnByValue: true, silent: true });
    }));
    try { await context.read(() => Promise.race([marking, new Promise<void>(resolve => { timer = setTimeout(resolve, MARK_MS); })])); }
    finally { clearTimeout(timer); }
  }
  /** Where the control a capture showed at a point is now, as a viewport point. `lost` says why there is none; undefined
   * means the capture cannot vouch for a control there, and the caller compares pixels instead. */
  private async findMarked(context: CommandContext, page: EnginePageStamp, captureId: string, from: { x: number; y: number }, keep: boolean): Promise<MarkedControl | { lost: string } | undefined> {
    const frames: { binding: NodeBinding; contextId: number; origin: { x: number; y: number } }[] = [];
    let frame: EnginePageStamp = page, was = from, origin = { x: 0, y: 0 }, moved = false;
    for (let depth = 0; depth < 8; depth++) {
      const binding = this.directory.binding(frame, 1), contextId = await context.read(() => this.readonlyWorlds.context(binding));
      const evaluate = async (expression: string, returnByValue: boolean): Promise<RecordValue> => object((await context.read(() => this.send(binding, "Runtime.evaluate", { expression, contextId, returnByValue, silent: true }))).result);
      const found = object((await evaluate(findExpression(captureId, was.x, was.y, keep), true)).value) as Partial<MarkedPoint>;
      if (found.state === "gone") return { lost: "the control at this point changed or left the page since the screenshot" };
      if (found.state === "unsure") return { lost: "the page changed since the screenshot and now has several controls like the one at this point" };
      if (found.state !== "found" || !finiteNumber(found.x) || !finiteNumber(found.y)) return undefined;
      moved ||= found.moved === true;
      const handle = string((await evaluate(keptExpression(captureId), false)).objectId);
      if (!handle) return undefined;
      const node = object((await context.read(() => this.send(binding, "DOM.describeNode", { objectId: handle }))).node);
      void this.send(binding, "Runtime.releaseObject", { objectId: handle }).catch(() => undefined);
      if (found.frame) {
        const child = this.directory.frames(page.pageId).find(item => item.frameId === node.frameId);
        if (!child) return undefined;
        frames.push({ binding, contextId, origin });
        was = { x: was.x - found.frame.was[0], y: was.y - found.frame.was[1] };
        origin = { x: origin.x + found.frame.now[0], y: origin.y + found.frame.now[1] };
        frame = child;
        continue;
      }
      if (!Number.isSafeInteger(node.backendNodeId)) return undefined;
      const at = { x: origin.x + found.x, y: origin.y + found.y };
      let covered = found.covered;
      if (found.inView && !covered) for (const outer of frames) {
        const shows = object((await context.read(() => this.send(outer.binding, "Runtime.evaluate", { expression: keptShowsExpression(captureId, at.x - outer.origin.x, at.y - outer.origin.y), contextId: outer.contextId, returnByValue: true, silent: true }))).result).value;
        if (shows !== true) covered = "something outside its frame";
      }
      return { ...at, moved, inView: found.inView === true, ...(covered ? { covered } : {}), node: this.directory.binding(frame, Number(node.backendNodeId)) };
    }
    return undefined;
  }
  /** A screenshot point as it lay in the viewport then, when the capture's controls can be asked about it. */
  private markedFrom(page: EnginePageStamp, point: EngineCapturePoint): { x: number; y: number } | undefined {
    const capture = this.captures.get(point.captureId);
    if (!capture || capture.pageId !== page.pageId || capture.documentGeneration !== page.documentGeneration) return undefined;
    if (point.x < 0 || point.y < 0 || point.x > Math.round(capture.clip.width * capture.scale) || point.y > Math.round(capture.clip.height * capture.scale)) return undefined;
    // Pinch zoom draws controls at another size than the page measures them.
    if (capture.spatial.scale !== 1) return undefined;
    return { x: capture.clip.x + point.x / capture.scale - capture.spatial.pageX + capture.spatial.offsetX, y: capture.clip.y + point.y / capture.scale - capture.spatial.pageY + capture.spatial.offsetY };
  }
  /** The point on the control a screenshot showed there, followed to where the page has it now: scrolled into view when it
   * left it, and still between two looks when it is on the move. */
  private async markedPoint(context: CommandContext, page: EnginePageStamp, action: { captureId: string; x: number; y: number }): Promise<{ point: MarkedControl; from: { x: number; y: number }; clip?: CaptureRecord["clip"]; again: () => Promise<MarkedControl> } | { lost: string } | undefined> {
    const capture = this.captures.get(action.captureId), from = this.markedFrom(page, action);
    if (!capture || !from) return undefined;
    const find = async (keep: boolean) => {
      try { return await this.findMarked(context, page, action.captureId, from, keep); }
      catch (error) { if (context.cancellation) throw error; return undefined; }
    };
    const again = async (): Promise<MarkedControl> => {
      let last = await find(true), cleared = false;
      const since = performance.now();
      for (let look = 0; look < 4 || performance.now() - since < REST_MS; look++) {
        if (!last || "lost" in last) throw new EngineError("stale_target", undefined, last?.lost ?? "the control at this point left the page; take a new screenshot");
        if (!last.inView) {
          if (look > 3) throw new EngineError("target_not_editable", undefined, OUT_OF_VIEW);
          const { node } = last;
          await context.scroll(() => this.send(node, "DOM.scrollIntoViewIfNeeded", { backendNodeId: node.backendNodeId }));
        } else if (look > 0) {
          const { covered } = last;
          if (covered && cleared) throw new EngineError("target_covered", undefined, covered);
          // Under a bar that stays at the window's edge, room around it brings it out; under a dialog nothing does.
          if (covered) {
            const { node } = last;
            cleared = true;
            await context.scroll(() => this.send(node, "DOM.scrollIntoViewIfNeeded", { backendNodeId: node.backendNodeId, rect: { x: 0, y: -160, width: 1, height: 400 } }));
          }
        }
        await this.waitForCondition(context, context.deadline, 16);
        const next = await find(true);
        if (next && !("lost" in next) && next.inView && !next.covered && last.inView && Math.abs(next.x - last.x) < 0.5 && Math.abs(next.y - last.y) < 0.5) return next;
        last = next;
      }
      throw new EngineError("target_moved", undefined, "The control at this point kept moving; retry once it settles.");
    };
    const first = await find(false);
    if (!first || "lost" in first) return first;
    // In place and uncovered, it is what the screenshot showed: no second look.
    const point = !first.moved && first.inView && !first.covered ? first : await again();
    return { point, from, again, ...(capture.clipped ? { clip: { ...capture.clip } } : {}) };
  }
  /** A screenshot point as a viewport point, once what was captured around it is still there. */
  private async capturePoint(context: CommandContext, page: EnginePageStamp, action: { captureId: string; x: number; y: number }, lost?: string, pixels = true): Promise<{ x: number; y: number; clip?: CaptureRecord["clip"] }> {
    const capture = this.captures.get(action.captureId);
    if (!capture || capture.pageId !== page.pageId) throw new EngineError("stale_target", undefined, "unknown captureId for this page; take a screenshot first");
    if (capture.documentGeneration !== page.documentGeneration) throw new EngineError("stale_target", undefined, "the page loaded a new document since this screenshot; take a new one");
    const imageWidth = Math.round(capture.clip.width * capture.scale), imageHeight = Math.round(capture.clip.height * capture.scale);
    if (action.x < 0 || action.y < 0 || action.x > imageWidth || action.y > imageHeight) throw new EngineError("stale_target", undefined, `the point is outside the ${imageWidth}x${imageHeight} screenshot`);
    const root = this.directory.binding(page, 1);
    const currentSpatial = await this.captureSpatialState(context, root);
    if (!sameCaptureSpatial(capture.spatial, currentSpatial)) {
      // A wheel turn presses nothing: it goes where the point is on the screen now.
      if (!pixels) return this.screenPoint(capture, action, currentSpatial);
      throw new EngineError("stale_target", undefined, lost ?? "the page scrolled, zoomed or resized since this screenshot; take a new one");
    }
    if (!pixels) return this.screenPoint(capture, action, currentSpatial);
    const recapture = async (): Promise<TileDigests> => {
      const shot = await context.read(() => this.send(root, "Page.captureScreenshot", {
        format: "png", fromSurface: true, captureBeyondViewport: capture.captureBeyondViewport===true,
        clip: captureClip(capture.clip, capture.spatial, capture.scale),
      })).catch((error: unknown) => { if (replyTooLarge(error)) return undefined; throw error; });
      if (!shot) return this.bandedTiles(context, root, capture.clip, capture.spatial, capture.captureBeyondViewport===true, capture.regions, capture.scale);
      const data = string(shot.data);
      if (!data) throw new EngineError("evidence_unavailable");
      try { return pngTileDigests(maskCapturedPng(data, capture.clip, capture.regions).base64); } catch { throw new EngineError("evidence_unavailable"); }
    };
    // A hidden tab's unobserved surface is stale, so it never matches a capture taken while observed.
    const currentTiles = capture.observedSurface ? await this.withPaintedSurface(context, page, recapture) : await recapture();
    // Animation elsewhere on the page does not invalidate a point: what was captured
    // around it must still be there, pixel for pixel.
    // The point is in image pixels; the page takes CSS pixels.
    const cssX = action.x / capture.scale, cssY = action.y / capture.scale;
    const capturedTiles = capture.tiles(), scale = capturedTiles.width / capture.clip.width;
    if (!sameTilesNear(capturedTiles, currentTiles, cssX * scale, cssY * scale, CAPTURE_POINT_RADIUS * scale)) throw new EngineError("stale_target", undefined, lost ?? "the page around this point changed since the screenshot; take a new one");
    const x = capture.clip.x + cssX-currentSpatial.pageX+currentSpatial.offsetX;
    const y = capture.clip.y + cssY-currentSpatial.pageY+currentSpatial.offsetY;
    if(x<0||y<0||x>=currentSpatial.width||y>=currentSpatial.height)throw new EngineError('target_moved');
    return { x, y, ...(capture.clipped ? { clip: { ...capture.clip } } : {}) };
  }
  /** The point as it lay on the screen when the screenshot was taken. */
  private screenPoint(capture: CaptureRecord, action: { x: number; y: number }, now: CaptureSpatialState): { x: number; y: number; clip?: CaptureRecord["clip"] } {
    const x = capture.clip.x + action.x / capture.scale - capture.spatial.pageX + capture.spatial.offsetX;
    const y = capture.clip.y + action.y / capture.scale - capture.spatial.pageY + capture.spatial.offsetY;
    if (x < 0 || y < 0 || x >= now.width || y >= now.height) throw new EngineError("target_moved", undefined, "The point is outside the window now; take a new screenshot.");
    return { x, y, ...(capture.clipped ? { clip: { ...capture.clip } } : {}) };
  }
  /** The frame under a viewport point, with the point in its own viewport. Chrome routes root-level input into an
   * out-of-process frame by the hit-test data its painted frames carry; a background tab's frame may have painted
   * nothing, so input there landed nowhere. That frame's own session takes input at its own coordinates. */
  private async framePoint(context: CommandContext, start: NodeBinding, x: number, y: number): Promise<{ binding: NodeBinding; x: number; y: number }> {
    // `start` is any frame of a renderer route; x and y are in that route's viewport.
    let binding = start;
    for (let depth = 0; depth < 8; depth++) {
      const route = this.directory.route(binding);
      const children = this.directory.frames(binding.pageId).filter(frame => { const parent = this.directory.parent(frame); return parent && this.directory.route(this.directory.binding(parent, 1)) === route && this.directory.route(this.directory.binding(frame, 1)) !== route; });
      if (!children.length) break;
      const scroll = object(object((await context.read(() => this.send(binding, "Runtime.evaluate", { expression: "({x:scrollX,y:scrollY})", returnByValue: true, silent: true }))).result).value);
      if (!finiteNumber(scroll.x) || !finiteNumber(scroll.y)) throw new EngineError("evidence_unavailable");
      const documentPoint = { x: Math.round(x + scroll.x), y: Math.round(y + scroll.y) };
      let hit: RecordValue, node: RecordValue;
      try {
        hit = await context.read(() => this.send(binding, "DOM.getNodeForLocation", { ...documentPoint, includeUserAgentShadowDOM: false }));
        node = object((await context.read(() => this.send(binding, "DOM.describeNode", { backendNodeId: hit.backendNodeId }))).node);
      } catch (error) { if (context.cancellation) throw error; break; }
      // An element that shows a frame names it, so the page's other frames need not be asked whose they are.
      const child = children.find(frame => frame.frameId === node.frameId);
      if (!child) break;
      // The frame's own viewport starts at its owner's content box.
      const content = object((await context.read(() => this.send(binding, "DOM.getBoxModel", { backendNodeId: hit.backendNodeId }))).model).content;
      if (!Array.isArray(content) || !finiteNumber(content[0]) || !finiteNumber(content[1])) throw new EngineError("evidence_unavailable");
      binding = this.directory.binding(child, 1); x -= content[0]; y -= content[1];
    }
    return { binding, x, y };
  }
  /** A saved sign-in, typed like `fill` into fields on `site` only. Every field is checked before any is typed: its frame
   * (as the browser reports it, not the page) is on the site or a subdomain over https (http only on loopback), a secret
   * value goes only into a password field and a password field only takes a secret value. Values are never returned,
   * compared outside the field or put in an error. */
  private async signInFill(context: CommandContext, page: EnginePageStamp, action: EngineSignInFill, host: EngineHostFill | undefined): Promise<EnginePostcondition> {
    if (!host || host.values.length !== action.fields.length) throw new EngineError("invalid_arguments");
    const results = host.results;
    results.length = 0;
    action.fields.forEach((_, field) => results.push({ field, state: "not_started" }));
    const bindings: NodeBinding[] = [];
    for (const [field, request] of action.fields.entries()) {
      try {
        const binding = await this.locate(context, page, request.target);
        if (!onSignInSite(await this.frameUrl(context, binding), action.site)) throw new EngineError("frame_off_site");
        const facts = await this.resolver.inspect(context, binding, { editable: true, allowSensitive: request.secret || request.code === true });
        if (request.secret && (facts.tag !== "input" || facts.type !== "password")) throw new EngineError("not_password_field");
        if (request.code) await this.codeBoxes(context, binding, host.values[field]!.length, true);
        bindings.push(binding);
      } catch (error) {
        const code = context.cancellation ?? engineErrorCode(error);
        results[field] = { field, state: "refused", errorCode: code };
        throw new EngineError(code, undefined, `sign-in field ${field}`);
      }
    }
    let met = true;
    for (const [field, binding] of bindings.entries()) {
      const secret = action.fields[field]!.secret;
      if (action.fields[field]!.code) {
        try {
          const holds = await this.codeFill(context, binding, host.values[field]!);
          results[field] = { field, state: holds ? "filled" : "not_met" };
          met &&= holds;
        } catch (error) {
          results[field] = { field, state: "not_met", errorCode: context.cancellation ?? engineErrorCode(error) };
          throw new EngineError(context.cancellation ?? engineErrorCode(error), undefined, `sign-in field ${field}`);
        }
        continue;
      }
      try {
        const facts = await this.resolver.inspect(context, binding, { editable: true, allowSensitive: secret });
        if (!facts.focused) await context.input(() => this.send(binding, "DOM.focus", { backendNodeId: binding.backendNodeId }));
        await this.selectAll(context, binding, secret);
        await this.focusedFacts(context, binding, true, secret);
        await context.input(() => this.send(binding, "Input.insertText", { text: host.values[field]! }));
        const holds = await this.fieldHolds(context, binding, host.values[field]!);
        results[field] = { field, state: holds ? "filled" : "not_met" };
        met &&= holds;
      } catch (error) {
        results[field] = { field, state: "not_met", errorCode: context.cancellation ?? engineErrorCode(error) };
        throw new EngineError(context.cancellation ?? engineErrorCode(error), undefined, `sign-in field ${field}`);
      }
    }
    return { state: met ? "met" : "not_met", kind: "value" };
  }
  /** The boxes a sign-in code goes into: the field itself, or, when it is one box of a split code input (one character
   * each), every box of that input in order. A password, payment or passkey field is never a code field. Only the
   * boxes' node IDs come back, never a value. With `check`, the boxes are only counted. */
  private async codeBoxes(context: CommandContext, binding: NodeBinding, length: number, check = false): Promise<NodeBinding[]> {
    return this.onElement(context, binding, async objectId => {
      const found = await context.read(() => this.send(binding, "Runtime.callFunctionOn", { objectId, functionDeclaration: CODE_BOXES, arguments: [{ value: length }], returnByValue: false, silent: true }));
      if (found.exceptionDetails || object(found.result).subtype !== "array") throw new EngineError("not_code_field");
      const groupId = string(object(found.result).objectId);
      const properties = await context.read(() => this.send(binding, "Runtime.getProperties", { objectId: groupId, ownProperties: true }));
      const boxes: NodeBinding[] = [];
      for (const property of Array.isArray(properties.result) ? properties.result.map(object) : []) {
        if (!/^\d+$/u.test(string(property.name))) continue;
        const elementId = string(object(property.value).objectId);
        if (!elementId) throw new EngineError("not_code_field");
        const node = object((await context.read(() => this.send(binding, "DOM.describeNode", { objectId: elementId }))).node);
        if (typeof node.backendNodeId !== "number") throw new EngineError("not_code_field");
        boxes[Number(property.name)] = { ...binding, backendNodeId: node.backendNodeId };
      }
      if ((boxes.length !== 1 && boxes.length !== length) || boxes.some(box => !box)) throw new EngineError("not_code_field");
      return check ? [] : boxes;
    });
  }
  /** A sign-in code typed into its field, or one character per box of a split code input, each box focused in turn. When
   * the boxes do not hold it after typing (an input that reads a code only from a paste), the code is offered once as a
   * paste event on the first box: the one page event this host-only fill dispatches, and no model command reaches it. */
  private async codeFill(context: CommandContext, binding: NodeBinding, code: string): Promise<boolean> {
    const boxes = await this.codeBoxes(context, binding, code.length);
    const parts = boxes.length === 1 ? [code] : [...code];
    for (const [index, box] of boxes.entries()) {
      const facts = await this.resolver.inspect(context, box, { editable: true, allowSensitive: true });
      if (!facts.focused) await context.input(() => this.send(box, "DOM.focus", { backendNodeId: box.backendNodeId }));
      await this.selectAll(context, box, true);
      await this.focusedFacts(context, box, true, true);
      await context.input(() => this.send(box, "Input.insertText", { text: parts[index]! }));
    }
    if (await this.codeHolds(context, binding, code)) return true;
    const first = boxes[0]!;
    await this.onElement(context, first, async objectId => {
      await context.input(() => this.send(first, "DOM.focus", { backendNodeId: first.backendNodeId }));
      await context.input(() => this.send(first, "Runtime.callFunctionOn", { objectId, functionDeclaration: CODE_PASTE, arguments: [{ value: code }], returnByValue: true, silent: true }));
    });
    // A paste handler may write the boxes on its next frame.
    const until = Math.min(context.deadline, performance.now() + 1_000);
    for (;;) {
      if (await this.codeHolds(context, binding, code)) return true;
      if (performance.now() >= until) return false;
      await new Promise(resolve => setTimeout(resolve, 50));
      context.checkpoint();
    }
  }
  /** Whether the code's field, or its boxes in order, now hold exactly the code; only a yes/no comes back. */
  private async codeHolds(context: CommandContext, binding: NodeBinding, code: string): Promise<boolean> {
    let boxes: NodeBinding[];
    try { boxes = await this.codeBoxes(context, binding, code.length); } catch (error) { if (context.cancellation) throw error; return false; }
    if (boxes.length === 1) return this.fieldHolds(context, boxes[0]!, code);
    for (const [index, box] of boxes.entries()) if (!await this.fieldHolds(context, box, code[index]!)) return false;
    return true;
  }
  /** The URL the browser reports for the frame a node is in. */
  private async frameUrl(context: CommandContext, binding: NodeBinding): Promise<string> {
    const tree = await context.read(() => this.send(binding, "Page.getFrameTree", {}));
    const find = (node: unknown): string | undefined => {
      const entry = object(node), frame = object(entry.frame);
      if (frame.id === binding.frameId) return string(frame.url);
      for (const child of Array.isArray(entry.childFrames) ? entry.childFrames : []) { const url = find(child); if (url !== undefined) return url; }
      return undefined;
    };
    return find(object(tree).frameTree) ?? "";
  }
  /** Whether the field now holds exactly the value, read inside the field's own frame; only a yes/no comes back. */
  private async fieldHolds(context: CommandContext, binding: NodeBinding, value: string): Promise<boolean> {
    return this.onElement(context, binding, async objectId => {
      const result = await context.read(() => this.send(binding, "Runtime.callFunctionOn", { objectId, functionDeclaration: "function(value){return this.value===value;}", arguments: [{ value }], returnByValue: true, silent: true }));
      return !result.exceptionDetails && object(result.result).value === true;
    });
  }
  private async selectAll(context: CommandContext, binding: NodeBinding, allowSensitive = false): Promise<void> {
    context.checkpoint();
    if (process.platform === "darwin") {
      // A keyless editing command: macOS never routes Command shortcuts from
      // CDP into the renderer, and held Meta events can stall headless input.
      await this.focusedFacts(context, binding, true, allowSensitive);
      await this.input!.selectRange(binding, ["selectAll"]);
      return;
    }
    await this.input!.chord(binding, ["Control", "a"], async () => { await this.focusedFacts(context, binding, true, allowSensitive); });
  }
  private async focusedFacts(context: CommandContext, binding: NodeBinding, editable: boolean, allowSensitive = false) {
    const facts = await this.resolver.inspect(context, binding, { editable, allowSensitive });
    if (!facts.focused) throw new EngineError("stale_target");
    return facts;
  }
  private async waitForGeneration(context: CommandContext, pageId: string, before: number): Promise<void> {
    for (;;) {
      context.checkpoint();
      if (this.directory.stamp(pageId).documentGeneration > before) return;
      if (performance.now() >= context.deadline) throw new EngineError("timed_out");
      await this.waitForCondition(context, context.deadline);
    }
  }
  /** The history index alone is no proof: Chromium already names an entry there while its page is still on the way, and
   * another move sent then is lost. `arrived` is the page's own word: it moved within its document or got a new one. */
  private async waitForHistoryIndex(context: CommandContext, pageId: string, targetIndex: number, arrived: () => boolean): Promise<void> {
    for (;;) {
      context.checkpoint();
      if (!arrived()) { await this.waitForCondition(context, context.deadline); continue; }
      const current = this.directory.stamp(pageId);
      const root = this.directory.binding(current, 1);
      const route = this.directory.route(root);
      const history = await context.read(() => this.connection.wire.send("Page.getNavigationHistory", {}, route));
      if (Number(history.currentIndex) === targetIndex) return;
      if (performance.now() >= context.deadline) throw new EngineError("timed_out");
      await this.waitForCondition(context, context.deadline);
    }
  }
  /**
   * Waits until the requested document is parsed. With `afterGeneration`, a document that replaced it (a script
   * redirect while it was still parsing, as sign-in pages do) also ends the wait once parsed: the requested one never
   * reaches DOMContentLoaded. With `until`, a document still parsing then ends the wait without an error; the result
   * says whether it was parsed.
   */
  private async waitForDocument(context: CommandContext, loaderId: string, pageId: string, afterGeneration?: number, until?: number): Promise<boolean> {
    context.checkpoint();
    if (this.dialogOpen(pageId)) throw new EngineError("dialog_opened");
    const parsed = () => {
      if (this.lifecycle.get(loaderId)?.has("DOMContentLoaded")) return true;
      if (afterGeneration === undefined) return false;
      let current: EnginePageStamp;
      try { current = this.directory.stamp(pageId); } catch { return false; }
      const loader = this.directory.loader(current);
      return current.documentGeneration > afterGeneration && loader !== loaderId && !!this.lifecycle.get(loader)?.has("DOMContentLoaded");
    };
    if (parsed()) return true;
    const bounded = until !== undefined && until < context.deadline;
    if (until !== undefined && this.stalledLoaders.has(loaderId)) return false;
    const done = await new Promise<boolean>((resolve, reject) => {
      const cleanup = () => { clearTimeout(timer); this.lifecycleWaiters.delete(wake); this.dialogWaiters.delete(dialog); context.signal.removeEventListener("abort", abort); };
      const abort = () => { cleanup(); reject(context.signal.reason); };
      const dialog = (openedPage: string) => { if (openedPage === pageId) { cleanup(); reject(new EngineError("dialog_opened")); } };
      const wake = () => { if (parsed()) { cleanup(); resolve(true); } };
      const timer = setTimeout(() => {
        cleanup();
        if (!bounded) { reject(new EngineError("timed_out")); return; }
        if (this.stalledLoaders.size >= 128) this.stalledLoaders.delete(this.stalledLoaders.values().next().value!);
        this.stalledLoaders.add(loaderId); resolve(false);
      }, Math.max(1, (bounded ? until : context.deadline) - performance.now()));
      this.lifecycleWaiters.add(wake); this.dialogWaiters.add(dialog); context.signal.addEventListener("abort", abort, { once: true }); wake();
    });
    context.checkpoint();
    return done;
  }
  private async captureSpatialState(context: CommandContext, root: NodeBinding): Promise<CaptureSpatialState> {
    const [metrics, dpr] = await Promise.all([context.read(() => this.send(root, "Page.getLayoutMetrics", {})),
      context.read(() => this.send(root, "Runtime.evaluate", { expression: "window.devicePixelRatio", returnByValue: true, silent: true }))]);
    const visual = object(metrics.cssVisualViewport??metrics.visualViewport);
    const layout = object(metrics.cssLayoutViewport??metrics.layoutViewport);
    const deviceScaleFactor = Number(object(dpr.result).value);
    if (!Number.isFinite(deviceScaleFactor) || deviceScaleFactor <= 0) throw new EngineError("evidence_unavailable");
    return {
      width: finiteNumber(visual.clientWidth) ? Number(visual.clientWidth) : 1280,
      height: finiteNumber(visual.clientHeight) ? Number(visual.clientHeight) : 720,
      offsetX: finiteNumber(visual.offsetX) ? Number(visual.offsetX) : 0,
      offsetY: finiteNumber(visual.offsetY) ? Number(visual.offsetY) : 0,
      pageX: finiteNumber(visual.pageX) ? Number(visual.pageX) : (finiteNumber(layout.pageX) ? Number(layout.pageX) : 0),
      pageY: finiteNumber(visual.pageY) ? Number(visual.pageY) : (finiteNumber(layout.pageY) ? Number(layout.pageY) : 0),
      scale: finiteNumber(visual.scale) ? Number(visual.scale) : 1,
      deviceScaleFactor,
      zoom: finiteNumber(visual.zoom) && visual.zoom > 0 ? Number(visual.zoom) : 1,
    };
  }
}

/** Narrower than any window this asks Chrome for by itself; macOS stops at 500. */
const NARROW_WINDOW = 500;
/** One character of a glob's class, as in `[0-9]` or `[!a-z]`. */
function classHas(set: string, char: string): boolean {
  const not = /^[!^]/u.test(set), body = not ? set.slice(1) : set;
  let has = false;
  for (let at = 0; at < body.length; at++) {
    if (body[at + 1] === "-" && at + 2 < body.length) { has ||= char >= body[at]! && char <= body[at + 2]!; at += 2; } else has ||= char === body[at];
  }
  return has !== not;
}
/** The glob with classes, somewhere in the URL: each step keeps every place the pattern may have reached. */
function globMatches(url: string, pattern: string): boolean {
  const parts = pattern.match(/\*+|\[[!^]?[^\]]+\]|[\s\S]/gu) ?? [];
  let places = new Set(Array.from({ length: url.length + 1 }, (_, at) => at));
  for (const part of parts) {
    if (part.startsWith("*")) { const first = Math.min(...places); places = new Set(Array.from({ length: url.length + 1 - first }, (_, at) => first + at)); continue; }
    const next = new Set<number>(), set = part.length > 2 ? part.slice(1, -1) : undefined;
    for (const at of places) if (at < url.length && (set === undefined ? url[at] === part : classHas(set, url[at]!))) next.add(at + 1);
    if (!next.size) return false;
    places = next;
  }
  return true;
}
/** A URL wait matches part of the URL; `*` (or `**`, as agents write globs) matches any run of characters, and `[0-9]`
 * one of a class unless the URL has those very characters. */
export function urlMatches(url: string, pattern: string): boolean {
  return literalPieces(url, pattern) || (/\[[^\]]+\]/u.test(pattern) && pattern.length <= 500 && url.length <= 4_000 && globMatches(url, pattern));
}
function literalPieces(url: string, pattern: string): boolean {
  if (!pattern.includes("*")) return url.includes(pattern);
  // Each fixed piece in order, searched left to right: linear, with no pattern compiled from agent input.
  let from = 0;
  for (const part of pattern.split(/\*+/u)) {
    if (!part) continue;
    const at = url.indexOf(part, from);
    if (at === -1) return false;
    from = at + part.length;
  }
  return true;
}

/** A document still parsing after this long is stalled (a script that never loads): it returns as loading. */
/** How long a step waits for its target at the most, and how long the page must have brought nothing new before it stops. */
/** Steps for the page as a whole, not for a control on it. */
const PAGE_STEPS = new Set<EngineInputAction["kind"]>(["back", "forward", "reload", "press", "scroll"]);
const TARGET_WAIT_MS = 15_000, TARGET_STILL_MS = 1_000;
/** How long a card or menu may take to close once the pointer left it. */
const CARD_CLOSES_MS = 700;
/** Whether what stopped a step before any input can pass by itself: the element is not there yet, or not usable yet. */
const mayCome = (error: unknown): boolean => error instanceof EngineError && (["not_found", "search_incomplete", "target_covered"].includes(error.code) || error.phase === NOT_YET);
/** The longest an action's answer waits for the page it led to. */
const ARRIVE_MS = 10_000, AWAITED_MS = 500, MOMENT_MS = 1_500;
/** Steps that press and change nothing. */
const LOOKS = new Set<EngineInputAction["kind"]>(["navigate", "back", "forward", "reload", "scroll", "hover", "move", "resize", "wait_for", "close_page"]);
const WAIT_PROBE_MS = 2_000;
/** `work`, or a refusal once `ms` passed. What it asked the browser for may still be answered; nobody waits for it. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new EngineError("timed_out")), ms); })]); }
  finally { clearTimeout(timer); }
}
/** How long a page stands still, loaded and with nothing in progress, before a wait for something on it ends. */
const STILL_MS = 5_000;
/** How long a wheel that moved nothing is watched, and how long at most for a page that has yet to draw. */
const SCROLL_LOOK_MS = 250, SCROLL_DRAWN_MS = 2_000;
/** How long nothing changes on a settled page, and how long a wait for that lasts by default. */
const SETTLED_MS = 500, SETTLE_WAIT_MS = 8_000;
/** How long a page shows nothing new, only changes it repeats, before it counts as settled too. */
const REPEATING_MS = 1_500;
/** A wait looks at the page this often when the page announces nothing (a closed shadow root, a style rule). */
const PULSE_MS = 1_000;
/** Frames with a question open at once, of the 64 messages the link to a person's own browser holds. */
const FRAMES_ASKED = 32;
type PagePulses = { frames: Map<string, FramePulse>; pending: Map<string, Promise<void>>; /** When a wait of a set length began. */ from?: number };
/** A wait's check that failed because the page moved under it, not because the request is wrong. */
function retryableProbe(error: unknown): boolean {
  return !(error instanceof EngineError) || ["search_incomplete", "stale_target", "evidence_unavailable", "read_failed", "timed_out"].includes(error.code);
}
/** Whether the page would have Chrome ask before it is left. Chrome asks for a page somebody did something on, only. */
const MINDS_LEAVING = `(()=>{if(!navigator.userActivation?.hasBeenActive)return false;const event=document.createEvent('BeforeUnloadEvent');event.initEvent('beforeunload',false,true);dispatchEvent(event);return event.defaultPrevented||event.returnValue!==''})()`;
/** Has a page ask nothing once told `newton-leave`, by the session or by the adapter as it closes the tab. Handlers run in the
 * order they came, so this one is there before the page's own. */
const LEAVES_QUIETLY = `{let leaves=false;addEventListener('newton-leave',()=>{leaves=true});addEventListener('beforeunload',event=>{if(leaves)event.stopImmediatePropagation()})}`;
const LEAVES_ANYWAY = `dispatchEvent(new Event('newton-leave'))`;
/** Takes the address of a link that the next click would open in a tab of its own, after the page's own handlers and unless
 * they took the click. LINK_TAKEN ends the watch and returns the address. */
const TAKES_LINK = `(()=>{globalThis.newtonLink?.();let url;const take=event=>{
  if(!event.isTrusted||event.defaultPrevented||event.button!==0)return;
  const link=event.composedPath().find(node=>node instanceof HTMLAnchorElement||node instanceof HTMLAreaElement);
  if(!link||!link.href||link.hasAttribute('download')||!/^https?:$/.test(link.protocol))return;
  const target=(link.target||document.querySelector('base[target]')?.target||'').toLowerCase();
  if(target!=='_blank'&&!event.metaKey&&!event.ctrlKey)return;
  event.preventDefault();url=link.href;
};
addEventListener('click',take);const timer=setTimeout(()=>removeEventListener('click',take),10000);
globalThis.newtonLink=()=>{clearTimeout(timer);removeEventListener('click',take);delete globalThis.newtonLink;return url};})()`;
const LINK_TAKEN = `globalThis.newtonLink?.()`;
const PARSE_WAIT_MS = 10_000;
/** Ends the wait for parsing at PARSE_WAIT_MS, leaving up to five seconds of the budget, and at least a quarter, to read the page. */
function parseDeadline(context: CommandContext): number {
  const now = performance.now(), remaining = context.deadline - now;
  return now + Math.min(PARSE_WAIT_MS, Math.max(0, remaining - Math.max(remaining / 4, Math.min(5_000, remaining / 2))));
}

function expectedTypedValue(before: { value?: string; selectionStart?: number; selectionEnd?: number }, inserted: string): string | undefined {
  if (before.value === undefined) return undefined;
  const start = before.selectionStart; const end = before.selectionEnd;
  if (start === undefined || end === undefined || start < 0 || end < start || end > before.value.length) return undefined;
  return `${before.value.slice(0, start)}${inserted}${before.value.slice(end)}`;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function sameCaptureSpatial(left: CaptureSpatialState, right: CaptureSpatialState): boolean {
  return left.width === right.width && left.height === right.height && left.offsetX === right.offsetX && left.offsetY === right.offsetY
    && left.pageX === right.pageX && left.pageY === right.pageY && left.scale === right.scale && left.deviceScaleFactor === right.deviceScaleFactor && left.zoom === right.zoom;
}

/** A box in CSS pixels as Page.captureScreenshot takes it. Its clip is in device-independent pixels, which are CSS pixels
 * only in a tab at 100%: at 80% the same numbers reach past the page, and the picture is a third blank, larger than it
 * says and masked in the wrong place. */
function captureClip(clip: CaptureRecord["clip"], spatial: CaptureSpatialState, scale: number): CaptureRecord["clip"] & { scale: number } {
  const { zoom, deviceScaleFactor } = spatial;
  return { x: clip.x * zoom, y: clip.y * zoom, width: clip.width * zoom, height: clip.height * zoom, scale: scale / deviceScaleFactor };
}


/** Read-only and bounded: scans at most 4000 elements and returns element/label pairs, never page data beyond labels. */
const PAGE_EXTRAS_SCRIPT = `(() => {
  const W = innerWidth, H = innerHeight;
  const label = el => (el.getAttribute("aria-label") || el.innerText || el.title || "").replace(/\\s+/g, " ").trim().slice(0, 120);
  const visible = el => { const r = el.getBoundingClientRect(); return r.width >= 8 && r.height >= 8 && r.bottom > 0 && r.top < H * 3 && r.right > 0 && r.left < W; };
  const { items: clickables, incomplete } = (${UNLISTED_CONTROLS})(24, 4000);
  let coverLayer = null;
  for (let el = document.elementFromPoint(W / 2, H / 2); el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (style.position === "fixed" || style.position === "sticky") { const r = el.getBoundingClientRect(); if (r.width * r.height >= 0.4 * W * H) coverLayer = el; break; }
  }
  const cover = [];
  if (coverLayer && !coverLayer.closest("[role=dialog],[role=alertdialog],dialog[open]")) {
    for (const el of coverLayer.querySelectorAll("a,button,input,select,textarea,[role=button],[role=link],[onclick],[tabindex]")) {
      if (cover.length >= 16) break;
      if (!visible(el)) continue;
      const name = label(el) || el.getAttribute("value") || el.getAttribute("placeholder") || ""; if (name) cover.push([el, name.slice(0, 120)]);
    }
  }
  return { clickables, cover, coverText: coverLayer && cover.length ? label(coverLayer).slice(0, 160) : undefined, incomplete };
})()`;

/** The rendered size equals the request, less at most a classic scrollbar. */
function fitsViewport(actual:unknown,requested:number):boolean{
  return typeof actual==='number'&&actual<=requested&&actual>=requested-24;
}
/** A sign-in site's own pages: the site or a subdomain of it, over https (http only on a loopback host). */
function onSignInSite(raw: string, site: string): boolean {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  const host = url.hostname.toLowerCase();
  const loopback = host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host === "[::1]";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return false;
  // An address has no subdomains.
  if (/^[0-9.]+$/u.test(host) || host.startsWith("[")) return host === site;
  return host === site || host.endsWith(`.${site}`);
}
