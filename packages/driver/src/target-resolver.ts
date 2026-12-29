import { UNLISTED_CONTROLS } from "./unlisted-controls.ts";
import { EngineError, nameKey, nameMatches, sameName, readableName, rolesFor, type EnginePageStamp, type EngineTarget } from "@newton-browser/core";
import type { CommandContext } from "./command-context.ts";
import { type NodeBinding } from "./page-directory.ts";
import { releaseRoleQueries, walkAXTree } from "./ax-snapshot.ts";

type RecordValue = Record<string, unknown>;
function object(value: unknown): RecordValue { return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {}; }
function string(value: unknown): string { return typeof value === "string" ? value : ""; }
function array(value: unknown): RecordValue[] { return Array.isArray(value) ? value.map(object) : []; }
/**
 * The box a control draws. A zero-size control (an icon button whose SVG overflows it) is drawn and hit by its
 * children, so their union stands in for it. Walks siblings by property: querySelectorAll fails V8's side-effect check.
 */
export const DRAWN_BOX = `function(element){
  const own=element.getBoundingClientRect();
  if(own.width&&own.height)return {left:own.left,top:own.top,width:own.width,height:own.height};
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,node=element.firstElementChild,count=0;
  while(node&&count++<64){
    const box=node.getBoundingClientRect();
    if(box.width&&box.height){left=Math.min(left,box.left);top=Math.min(top,box.top);right=Math.max(right,box.right);bottom=Math.max(bottom,box.bottom);}
    if(node.firstElementChild){node=node.firstElementChild;continue;}
    while(node&&node!==element&&!node.nextElementSibling)node=node.parentElement;
    node=node&&node!==element?node.nextElementSibling:null;
  }
  return right>left&&bottom>top?{left,top,width:right-left,height:bottom-top,drawn:true}:{left:own.left,top:own.top,width:own.width,height:own.height};
}`;

/** Text over several lines (a link in a paragraph) has a box around them all, whose middle may be other text: it is
 * pointed at on its widest line, of those that show in the given part of the window. Apart from the inspection, which must
 * not touch the page: Chrome 156 counts this reading among what does, 159 does not. */
const TEXT_LINE = `function(left,top,right,bottom){
  const lines=[...this.getClientRects()].filter(box=>box.width>=1&&box.height>=1);
  if(lines.length<2)return null;
  const shown=lines.filter(box=>box.left+box.width/2>=left&&box.left+box.width/2<right&&box.top+box.height/2>=top&&box.top+box.height/2<bottom);
  const widest=(shown.length?shown:lines).reduce((best,box)=>box.width>best.width?box:best);
  return {x:widest.left,y:widest.top,width:widest.width,height:widest.height,shown:shown.length>0};
}`;

const fieldInspection = `function(pointer=false) {
  const tag = this.tagName?.toLowerCase();
  const type = (this.getAttribute('type') || 'text').toLowerCase();
  const autocomplete = (this.getAttribute('autocomplete') || '').toLowerCase();
  const sensitive = type === 'password' || /password|one-time-code|cc-|webauthn/.test(autocomplete);
  let focusRoot=this,focusDepth=0;
  while(focusRoot.parentNode&&focusDepth++<256)focusRoot=focusRoot.parentNode;
  const focused=!focusRoot.parentNode&&focusRoot.activeElement===this;
  // A focused text box takes typed text even when it is not a native field: a code editor's EditContext element (VS Code
  // web, Monaco) has the textbox role and receives inserted text itself.
  const editable = tag === 'textarea' || tag === 'select' || this.isContentEditable || (tag === 'input' && ['text','search','email','url','tel','number','password'].includes(type))
    || (focused && this.getAttribute('role') === 'textbox');
  // A password field is editable, but sensitive: only a host sign-in fill (allowSensitive) gets past the sensitivity check.
  const rect = (${DRAWN_BOX})(this);
  const visible = !!(rect.width && rect.height) && getComputedStyle(this).visibility !== 'hidden';
  let pointerInView,lines;
  if(pointer){
    const view=this.ownerDocument.defaultView;
    let left=0,top=0,right=view.innerWidth,bottom=view.innerHeight,ancestor=this.parentElement,count=0;
    // Only an ancestor that contains the box clips it: a fixed box escapes every ancestor up to a transformed one,
    // an absolute box escapes static ones. The containing ancestor's own position then decides what clips it.
    let position=getComputedStyle(this).position;
    while(ancestor&&count++<128){
      const style=getComputedStyle(ancestor),box=ancestor.getBoundingClientRect();
      const containsFixed=style.transform!=='none'||style.perspective!=='none'||style.filter!=='none'||/paint|layout|strict|content/.test(style.contain)||/transform|perspective|filter/.test(style.willChange);
      const contains=position==='fixed'?containsFixed:position==='absolute'?style.position!=='static'||containsFixed:true;
      if(contains){
        if(/auto|scroll|hidden|clip/.test(style.overflowX)){left=Math.max(left,box.left);right=Math.min(right,box.right);}
        if(/auto|scroll|hidden|clip/.test(style.overflowY)){top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);}
        position=style.position;
      }
      ancestor=ancestor.parentElement;
    }
    // Higher than one line of its text: its lines are looked up in a call of their own.
    const style=getComputedStyle(this);
    if(!ancestor&&!rect.drawn&&style.display==='inline'&&rect.height>1.8*parseFloat(style.fontSize))lines={left,top,right,bottom};
    // A drawn box counts while any of it shows, as a person would tap the part they see.
    if(!ancestor)pointerInView=rect.drawn?Math.min(right,rect.left+rect.width)-Math.max(left,rect.left)>=1&&Math.min(bottom,rect.top+rect.height)-Math.max(top,rect.top)>=1
      :rect.left+rect.width/2>=left&&rect.left+rect.width/2<right&&rect.top+rect.height/2>=top&&rect.top+rect.height/2<bottom;
  }
  // Sensitivity gates the access itself, including geometry-only masking inspection.
  const currentValue = sensitive || !editable ? undefined :
    tag === 'input' || tag === 'textarea' || tag === 'select' ? this.value : this.isContentEditable ? (this.textContent || '') : undefined;
  // closest() is not side-effect free for V8's check; walk ancestors with getAttribute.
  let ariaDisabled=false;
  for(let node=this,depth=0;node&&depth<64&&!ariaDisabled;node=node.parentElement,depth++)ariaDisabled=node.getAttribute('aria-disabled')==='true';
  // A checkbox or radio's label answers for it: a choice hidden under its label is pressed and read there.
  const real=tag==='label'?this.control:null,box=real&&real.localName==='input'&&(real.type==='checkbox'||real.type==='radio')?real:this;
  return { sensitive, editable, connected: this.isConnected, disabled: !!box.disabled, ariaDisabled,
    readonly: !!this.readOnly, visible, focused,
    tag, type, checked: typeof box.checked === 'boolean' ? box.checked : this.getAttribute('aria-checked') === 'true', checkable: box.localName === 'input' ? box.type === 'checkbox' || box.type === 'radio' : ['true', 'false', 'mixed'].includes(this.getAttribute('aria-checked')), selected: !!this.selected, pointerInView, drawn: !!rect.drawn,
    multiple: tag === 'select' || (tag === 'input' && type === 'file') ? !!this.multiple : undefined,
    lines, bbox: visible ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height } : undefined,
    selectionStart: !sensitive && typeof this.selectionStart === 'number' ? this.selectionStart : undefined,
    selectionEnd: !sensitive && typeof this.selectionEnd === 'number' ? this.selectionEnd : undefined,
    value: !sensitive && editable ? currentValue : undefined };
}`;

interface TargetResolverContext {
  directory: {
    resolve(ref: string, pageId: string, snapshotId?: string): NodeBinding;
    binding(page: EnginePageStamp, backendNodeId: number): NodeBinding;
    frames(pageId: string): readonly EnginePageStamp[];
    parent(page: EnginePageStamp): EnginePageStamp | undefined;
    owner(page: EnginePageStamp): EnginePageStamp | undefined | null;
    route(binding: NodeBinding): string;
    publish(bindings: readonly NodeBinding[]): { refs: readonly string[] };
  };
  send(binding: NodeBinding, method: string, params: RecordValue): Promise<RecordValue>;
  pendingAttachments(): number;
  pendingFrames(): number;
  /** Of those, the ones that appeared a moment ago and may still show something to match. */
  freshFrames(): number;
}
// Chromium can withhold an AX query reply for a frame; an unanswered frame leaves the search incomplete.
/** The phase of a refusal that can pass by itself: the element is there, not yet usable. */
export const NOT_YET = "not_yet";
const AX_QUERY_MS = 2500;
/** How long an embedded frame's role query may take before its tree is read beside it. */
const WALK_AFTER_MS = 100;
const withheld = <T,>(reply: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  void reply.catch(() => undefined);
  return Promise.race([reply, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new EngineError("search_incomplete")), AX_QUERY_MS); })]).finally(() => clearTimeout(timer));
};
/** The control roles this document can hold, by its tags and role attributes, open shadow roots included; null when the DOM
 * cannot say (a custom element may set its role in script or hide a closed root, media and date fields draw their own). */
const ROLES_PRESENT = `function(){
  const found = new Set(), text = ['textbox', 'searchbox', 'combobox'];
  const inputs = { checkbox: ['checkbox', 'switch'], radio: ['radio'], range: ['slider'], number: ['spinbutton', 'combobox'], button: ['button'], submit: ['button'], reset: ['button'], image: ['button'], file: ['button'], color: ['button'], hidden: [] };
  const tags = { a: ['link'], area: ['link'], button: ['button', 'combobox'], textarea: text, select: ['combobox'], option: ['option'], summary: ['DisclosureTriangle', 'button'] };
  const walk = root => {
    for (const el of root.querySelectorAll('*')) {
      const tag = el.localName;
      if (tag.includes('-') || tag === 'video' || tag === 'audio' || tag === 'input' && ['date', 'time', 'month', 'week', 'datetime-local'].includes(el.type)) return false;
      for (const role of tag === 'input' ? inputs[el.type] || text : Object.hasOwn(tags, tag) ? tags[tag] : []) found.add(role);
      const given = el.getAttribute('role');
      if (given) for (const role of given.toLowerCase().split(/\\s+/)) found.add(role);
      if (el.hasAttribute('contenteditable')) for (const role of text) found.add(role);
      if (el.shadowRoot && !walk(el.shadowRoot)) return false;
    }
    return true;
  };
  return walk(this) ? [...found] : null;
}`;
/** A read that failed because its frame was replaced or left: Chromium's own protocol error, or the directory's. */
export function frameLeft(error: unknown): boolean {
  return !(error instanceof EngineError) || error.code === "search_incomplete" || error.code === "stale_target";
}
/** Matches an ambiguous target names by ref. */
const CANDIDATES = 6;
/** For each argument: whether it shows, its middle in the window, how it reads, and the argument before it that holds it (its own middle on this one). */
const CANDIDATE_FACTS = `function(...items){
  const up = node => node.assignedSlot || node.parentNode || node.host || null;
  const holds = (outer, node) => { for (let depth = 0; node && depth < 512; depth++) { if (node === outer) return true; node = up(node); } return false; };
  const shown = items.map(item => { const rect = item.getBoundingClientRect(); return rect.width > 0 && rect.height > 0 && (!item.checkVisibility || item.checkVisibility({ visibilityProperty: true })); });
  return items.map((item, index) => {
    const rect = item.getBoundingClientRect(), x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height / 2);
    let inPrevious = -1;
    // Only where a click on the outer one lands on this one anyway.
    for (let other = index - 1; other >= 0 && inPrevious < 0; other--) if (shown[other] && item !== items[other] && holds(items[other], item)) {
      const outer = items[other].getBoundingClientRect(), midX = outer.left + outer.width / 2, midY = outer.top + outer.height / 2;
      if (midX >= rect.left && midX <= rect.right && midY >= rect.top && midY <= rect.bottom) inPrevious = other;
    }
    const text = String(item.getAttribute('aria-label') || item.innerText || item.getAttribute('title') || item.getAttribute('name') || '').replace(/\\s+/g, ' ').trim().slice(0, 60);
    return { shown: shown[index], x, y, inView: x >= 0 && y >= 0 && x < innerWidth && y < innerHeight, inPrevious, text };
  });
}`;
type SemanticNode = { binding: NodeBinding; name: string };
const REMOVED = "The element was removed from the page; observe again.";
const quoted = (value: string): string => JSON.stringify(value.length > 80 ? `${value.slice(0, 79)}…` : value);
/** Up to six names as they read, in page order, untrusted page content. */
function listed(nodes: readonly SemanticNode[]): string {
  const names = [...new Set(nodes.map(node => readableName(node.name)))];
  const shown = names.slice(0, 6).map(name => name ? quoted(name) : "(no name)");
  return `${shown.join(", ")}${names.length > shown.length ? `, and ${names.length - shown.length} more` : ""}`;
}
/** Why a semantic target found nothing: what has the role, and whether part of a name matches. */
function missingDetail(nodes: readonly SemanticNode[], target: Extract<EngineTarget, { kind: "semantic" }>, roles: readonly string[]): string {
  const kind = target.role === "control" ? "control" : roles.join(" or ");
  const wanted = `${kind} ${!target.name ? "without a name" : target.exact ? "named" : "whose name contains"} ${target.name ? quoted(readableName(target.name)) : ""}`.trimEnd();
  if (!nodes.length) return target.role === "control" ? "The page has no control to act on yet." : `Nothing on the page has role ${kind}, so no ${wanted}. Observe for the roles it has.`;
  const partial = target.exact ? nodes.filter(node => nameMatches(node.name, target.name, false)) : [];
  return `No ${wanted}. ${nodes.length} ${target.role === "control" ? "controls" : "with that role"}: ${listed(nodes)}.${partial.length ? ` ${partial.length} contain it: pass exact false to match part of a name.` : ""}`;
}
export type TargetResolverFacts = Readonly<{
  sensitive: boolean;
  editable: boolean;
  connected: boolean;
  disabled: boolean;
  /** The element or an ancestor says aria-disabled="true": a custom control that is not usable yet. */
  ariaDisabled?: boolean;
  readonly: boolean;
  visible: boolean;
  focused: boolean;
  pointerInView?: boolean;
  /** The box is the area the control's children draw, as the control itself has no size. */
  drawn?: boolean;
  tag?: string;
  type?: string;
  checked?: boolean;
  /** A checkbox, radio or switch, native or custom (aria-checked). */
  checkable?: boolean;
  selected?: boolean;
  multiple?: boolean;
  selectionStart?: number;
  selectionEnd?: number;
  bbox?: { x: number; y: number; width: number; height: number };
  /** For text over several lines, the one to point at. */
  line?: { x: number; y: number; width: number; height: number };
  value?: string;
}>;

/** Matches a read scope may try in turn when the first renders nothing. */
export const READ_CANDIDATE_LIMIT = 8;

/** Shared target resolution and fact collection for input primitives. */
export class TargetResolver {
  private readonly directory: TargetResolverContext["directory"];
  private readonly sendBinding: TargetResolverContext["send"];
  private readonly pendingAttachmentsCount: TargetResolverContext["pendingAttachments"];
  private readonly pendingFrameCount: TargetResolverContext["pendingFrames"];
  private readonly freshFrameCount: TargetResolverContext["freshFrames"];
  /** Embedded documents that answered by their tree and not by a role query. */
  private readonly undrawn = new Set<string>();
  constructor(context: TargetResolverContext) {
    this.directory = context.directory;
    this.sendBinding = context.send;
    this.pendingAttachmentsCount = context.pendingAttachments;
    this.pendingFrameCount = context.pendingFrames;
    this.freshFrameCount = context.freshFrames;
  }
  /** `firstOfMany` (reads only): several matches resolve to the first in page order and the count is reported; actions stay exact.
   * A read takes the first match among the frames that are ready; an action needs every frame searched, to rule out a second match.
   * `leaveOut` (an action whose page would not settle): embedded frames still coming or going are left out of the search
   * instead of refusing it; the frames that are ready must still hold exactly one match.
   * With `candidates`, the first matches in page order (at most READ_CANDIDATE_LIMIT) are listed too, so a read can pass over
   * one that renders nothing (a hidden phone-layout copy of a desktop summary). */
  async resolve(context: CommandContext, page: EnginePageStamp, target: EngineTarget, firstOfMany?: { count: number; candidates?: NodeBinding[] }, leaveOut = false): Promise<NodeBinding> {
    if (target.kind === "ref") return this.directory.resolve(target.ref, page.pageId, target.snapshotId);
    this.directory.binding(page, 1);
    const pending = this.pendingAttachmentsCount() + this.pendingFrameCount();
    const loading = pending ? `${pending} frame(s) were still loading.` : undefined;
    // A frame has its moment to load from when it appeared, not again at every action.
    if (loading && !firstOfMany && !leaveOut && this.isSettling()) throw new EngineError("search_incomplete", undefined, `${loading} A second match could not be ruled out; retry once the page settles, or act on a ref from observe.`);
    if (target.kind === "semantic") return this.semantic(context, page, target, firstOfMany, loading, leaveOut);
    const matches: NodeBinding[] = [];
    let count = 0;
    let skipped = 0;
    for (const frame of this.directory.frames(page.pageId)) {
      const owner = this.directory.owner(frame);
      // A frame that cannot be placed (its owner already left) shows nothing to read or act on.
      if (owner === null) continue;
      let base: NodeBinding, result: RecordValue;
      try {
        base = this.directory.binding(frame, 1);
        const nodeId = await this.documentRoot(context, frame, base);
        const frameBase = base;
        result = await context.read(() => this.sendBinding(frameBase, "DOM.querySelectorAll", { nodeId, selector: target.selector })).catch((error: unknown) => {
          // Chromium refuses a selector that is not CSS ("DOM Error while querying"), such as Playwright's :has-text().
          if (!(error instanceof EngineError) && /while querying/i.test(String((error as Error | undefined)?.message)))
            throw new EngineError("invalid_arguments", undefined, `Selector ${quoted(target.selector)} is not valid CSS (extensions such as :has-text() are not CSS); use a CSS selector, or a semantic target with the text as its name.`);
          throw error;
        });
      } catch (error) {
        // A read takes the first match in page order: a child frame being replaced right now (an ad reloading) is left
        // out of it rather than failing the read. An action still needs every frame, to rule out a second match.
        if (context.cancellation || !owner || !(firstOfMany || leaveOut) || !frameLeft(error)) throw error;
        skipped++;
        continue;
      }
      const ids = Array.isArray(result.nodeIds) ? result.nodeIds : [];
      count += ids.length;
      const wanted = !firstOfMany ? CANDIDATES : firstOfMany.candidates ? READ_CANDIDATE_LIMIT : 1;
      for (const id of ids) {
        if (matches.length >= wanted) break;
        const described = await context.read(() => this.sendBinding(base, "DOM.describeNode", { nodeId: id }));
        const backendNodeId = Number(object(described.node).backendNodeId);
        if (Number.isSafeInteger(backendNodeId) && backendNodeId > 0) matches.push(this.directory.binding(frame, backendNodeId));
      }
    }
    const unread = loading ?? (skipped ? `${skipped} frame(s) were being replaced.` : undefined);
    if (!matches.length) throw new EngineError(unread ? "search_incomplete" : "not_found", undefined, `${unread ? `${unread} ` : ""}No element matches selector ${quoted(target.selector)}.`);
    if (firstOfMany) { firstOfMany.count += count; firstOfMany.candidates?.push(...matches); }
    else if (count > 1) return this.oneOf(context, matches, count, `Selector ${quoted(target.selector)} matches ${count} elements`);
    return matches[0]!;
  }
  /** As written first: Chromium compares the name in the renderer, so only matching nodes cross the connection. Then as
   * names read (invisible characters dropped, whitespace collapsed; exact false: any part, ignoring case), comparing
   * every node with the role, so a name copied from an observation finds its element. */
  private async semantic(context: CommandContext, page: EnginePageStamp, target: Extract<EngineTarget, { kind: "semantic" }>, firstOfMany: { count: number; candidates?: NodeBinding[] } | undefined, loading: string | undefined, leaveOut: boolean): Promise<NodeBinding> {
    // A role also finds its ARIA subclass roles; observe lists <summary> (Chromium's internal DisclosureTriangle) as a button.
    const roles = rolesFor(target.role);
    const axRoles = target.role === "button" || target.role === "control" ? [...roles, "DisclosureTriangle"] : roles;
    // Any control: always as written first, which is one small reply; the nodes of a long page do not fit in one.
    if ((target.exact || target.role === "control") && target.name) {
      const written = await this.search(context, page, axRoles, target.name, firstOfMany !== undefined || leaveOut);
      const found = written.nodes.filter(node => node.name === target.name);
      if (found.length) return this.choose(context, found, target, firstOfMany);
    }
    const all = await this.search(context, page, axRoles, undefined, firstOfMany !== undefined || leaveOut);
    // The whole name, as written first, then in other capitals; only then, for one named by part of its text, those that contain it.
    const written = target.exact ? all.nodes.filter(node => nameMatches(node.name, target.name, true)) : [];
    const whole = written.length ? written : all.nodes.filter(node => sameName(node.name, target.name));
    const found = whole.length || target.exact ? whole : all.nodes.filter(node => nameMatches(node.name, target.name, false));
    if (found.length) return this.choose(context, found, target, firstOfMany);
    const unlisted = target.name && ["control", "checkbox", "radio", "clickable"].includes(target.role) ? await this.unlisted(context, page, target) : [];
    if (unlisted.length) return this.choose(context, unlisted, target, firstOfMany);
    const incomplete = [loading, all.incomplete].filter(Boolean).join(" ");
    throw new EngineError(incomplete ? "search_incomplete" : "not_found", undefined, `${incomplete ? `${incomplete} ` : ""}${missingDetail(all.nodes, target, roles)}`);
  }
  /** Controls of this name that the accessibility tree leaves out. */
  private async unlisted(context: CommandContext, page: EnginePageStamp, target: Extract<EngineTarget, { kind: "semantic" }>): Promise<SemanticNode[]> {
    const frames = await Promise.all(this.directory.frames(page.pageId).map(async frame => {
      const base = this.directory.binding(frame, 1), group = "newton-browser-unlisted";
      const send = (method: string, params: RecordValue) => context.read(() => this.sendBinding(base, method, params));
      try {
        if (!await this.rendered(context, frame)) return [];
        const objectId = string(object((await send("Runtime.evaluate", { expression: `(${UNLISTED_CONTROLS})(200,20000).items`, returnByValue: false, silent: true, objectGroup: group })).result).objectId);
        if (!objectId) return [];
        const named = array(object((await send("Runtime.callFunctionOn", { objectId, functionDeclaration: "function(){return this.map((item,index)=>({index,name:item[1],role:item[2]}));}", returnByValue: true, silent: true })).result).value);
        const fits = named.filter(item => (target.role === "control" || item.role === target.role) && (sameName(string(item.name), target.name) || nameMatches(string(item.name), target.name, target.exact)));
        // A filter's words often carry a count after them ("Black 74"): the one that says just the name comes first, then one that starts with it.
        const exact = fits.filter(item => nameMatches(string(item.name), target.name, true) || nameKey(string(item.name).replace(/\s*\(?\d[\d.,]*\)?$/u, "")).toLocaleLowerCase() === nameKey(target.name).toLocaleLowerCase()), first = exact.length ? exact : fits.filter(item => nameKey(string(item.name)).toLocaleLowerCase().startsWith(nameKey(target.name).toLocaleLowerCase()));
        const nodes: SemanticNode[] = [];
        for (const item of (first.length ? first : fits).slice(0, READ_CANDIDATE_LIMIT)) {
          const element = string(object((await send("Runtime.callFunctionOn", { objectId, functionDeclaration: "function(index){return this[index][0];}", arguments: [{ value: item.index }], silent: true, objectGroup: group })).result).objectId);
          const node = object((await send("DOM.describeNode", { objectId: element })).node);
          if (Number.isSafeInteger(node.backendNodeId) && Number(node.backendNodeId) > 0) nodes.push({ binding: this.directory.binding(frame, Number(node.backendNodeId)), name: string(item.name) });
        }
        return nodes;
      } catch (error) { if (context.cancellation) throw error; return []; }
      finally { void this.sendBinding(base, "Runtime.releaseObjectGroup", { objectGroup: group }).catch(() => undefined); }
    }));
    return frames.flat();
  }
  private async choose(context: CommandContext, found: readonly SemanticNode[], target: Extract<EngineTarget, { kind: "semantic" }>, firstOfMany: { count: number; candidates?: NodeBinding[] } | undefined): Promise<NodeBinding> {
    if (firstOfMany) { firstOfMany.count += found.length; firstOfMany.candidates?.push(...found.slice(0, READ_CANDIDATE_LIMIT).map(node => node.binding)); return found[0]!.binding; }
    if (found.length === 1) return found[0]!.binding;
    return this.oneOf(context, found.map(node => node.binding), found.length, `${found.length} elements with role ${target.role} match ${quoted(readableName(target.name))}`, listed(found));
  }
  /** Several matches for an action: the only one that shows, or the innermost when each holds the next (one click reaches
   * them all). Otherwise refuses, naming each by a ref to act on next and where it is, so nothing has to be read again. */
  private async oneOf(context: CommandContext, bindings: readonly NodeBinding[], count: number, what: string, names?: string): Promise<NodeBinding> {
    const first = bindings.slice(0, CANDIDATES);
    let facts: RecordValue[] = [];
    if (first.every(binding => this.directory.route(binding) === this.directory.route(first[0]!) && binding.frameId === first[0]!.frameId)) try {
      const ids = await Promise.all(first.map(async binding => string(object((await context.read(() => this.sendBinding(binding, "DOM.resolveNode", { backendNodeId: binding.backendNodeId }))).object).objectId)));
      try {
        if (ids.every(Boolean)) facts = array(object((await context.read(() => this.sendBinding(first[0]!, "Runtime.callFunctionOn", { objectId: ids[0], functionDeclaration: CANDIDATE_FACTS, arguments: ids.map(objectId => ({ objectId })), returnByValue: true, silent: true }))).result).value);
      } finally { for (const objectId of ids) if (objectId) void this.sendBinding(first[0]!, "Runtime.releaseObject", { objectId }).catch(() => undefined); }
    } catch (error) { if (context.cancellation) throw error; }
    if (count === first.length && facts.length === count) {
      const shown = facts.map((fact, index) => ({ fact, index })).filter(({ fact }) => fact.shown === true);
      if (shown.length && shown.every(({ fact }, at) => !at || fact.inPrevious === shown[at - 1]!.index)) return first[shown.at(-1)!.index]!;
    }
    const { refs } = this.directory.publish(first);
    const each = refs.map((ref, index) => {
      const fact = facts[index], text = string(fact?.text);
      return `${ref}${text ? ` ${quoted(text)}` : ""}${!fact ? "" : fact.shown !== true ? " (hidden)" : ` at ${Number(fact.x)},${Number(fact.y)}${fact.inView === true ? "" : " (outside the window)"}`}`;
    });
    throw new EngineError("ambiguous", undefined, `${what}${facts.length || !names ? "" : `: ${names}`}. Act on one by its ref: ${each.join("; ")}${count > first.length ? `; and ${count - first.length} more` : ""}.`);
  }
  private async search(context: CommandContext, page: EnginePageStamp, axRoles: readonly string[], accessibleName: string | undefined, read: boolean): Promise<{ nodes: SemanticNode[]; incomplete?: string }> {
    // Every frame is searched at once, so frames that each withhold their reply cost one bound, not one each.
    const frames = await Promise.all(this.directory.frames(page.pageId).map(async frame => ({ frame, ...await this.searchFrame(context, frame, axRoles, accessibleName).catch((error: unknown): { results?: RecordValue[]; unanswered?: string } => {
      // An embedded frame replaced during the search ("no node with given id") says nothing about the page around it.
      if (context.cancellation || frame.frameId === page.frameId || !frameLeft(error)) throw error;
      return { unanswered: "An embedded frame was replaced during the search." };
    }) })));
    const nodes: SemanticNode[] = [];
    let visited = 0, incomplete: string | undefined;
    for (const { frame, results, unanswered } of frames) {
      if (unanswered) {
        if (!read) throw new EngineError("search_incomplete", undefined, `${unanswered} Retry, or act on a ref from observe.`);
        incomplete ??= unanswered; continue;
      }
      for (const result of results ?? []) for (const node of array(result.nodes)) {
        if (!axRoles.includes(String(object(node.role).value))) continue;
        if (++visited > 20_000) {
          const reason = `More than 20000 elements have role ${axRoles[0]}.`;
          if (!read) throw new EngineError("search_incomplete", undefined, `${reason} Act on a ref from observe, or use a selector.`);
          return { nodes, incomplete: incomplete ?? reason };
        }
        const backendNodeId = Number(node.backendDOMNodeId);
        if (node.ignored || !Number.isSafeInteger(backendNodeId) || backendNodeId <= 0) continue;
        nodes.push({ binding: this.directory.binding(frame, backendNodeId), name: string(object(node.name).value) });
      }
    }
    return { nodes, ...(incomplete ? { incomplete } : {}) };
  }
  /** One frame's nodes with these roles; none for a frame that cannot hold a target; why, when it could not be searched. */
  private async searchFrame(context: CommandContext, frame: EnginePageStamp, axRoles: readonly string[], accessibleName: string | undefined): Promise<{ results?: RecordValue[]; unanswered?: string }> {
    const base = this.directory.binding(frame, 1);
    // A child frame with no rendered box cannot hold an actionable target, and
    // Chromium may never answer an AX query for it (a hidden 0x0 cart-sync frame).
    if (!await this.rendered(context, frame)) return {};
    // By the document's lasting id: the frames of one renderer are searched at once, and each DOM.getDocument there takes
    // back the short ids the others were just given, which read as a frame replaced on every try.
    const root = { backendNodeId: await this.documentNode(context, frame, base) };
    // Chromium filters inside the renderer; unrelated article text and its
    // inline layout fragments never become a giant protocol response.
    const send = (method: string, params: RecordValue) => context.read(() => this.sendBinding(base, method, params));
    // Many roles with one name take one query, filtered here. Each query walks the frame's whole tree, so on a long page
    // the many without a name go a few at a time: together they would share, and spend, one bound.
    const present = axRoles.length > 4 && accessibleName === undefined ? await this.rolesPresent(send, root) : undefined;
    const queries = axRoles.length > 4 && accessibleName !== undefined ? [{ accessibleName }] : axRoles.filter(role => !present || present.has(role)).map(role => ({ role, ...(accessibleName === undefined ? {} : { accessibleName }) }));
    const byRole = (tree: readonly RecordValue[]) => [{ nodes: tree.filter(node => axRoles.includes(string(object(node.role).value))) }];
    // Chromium answers a role query only after the frame draws, and an embedded frame out of view does not draw: its
    // query waits for good, while its whole tree reads at once. So the tree is read beside a query that is slow to
    // answer, at once for a frame known to withhold, and the first to come back is the answer. A query on a frame that
    // left (it has no owner any more) is never answered either.
    const key = `${frame.frameId}:${frame.documentGeneration}`;
    let done = false, timer: ReturnType<typeof setTimeout> | undefined;
    const walked = this.directory.owner(frame) ? new Promise<RecordValue[] | undefined>(resolve => {
      const walk = () => { if (done) return; void walkAXTree((method, params) => done ? Promise.reject(new EngineError("cancelled")) : send(method, params), frame.frameId).then(resolve, () => resolve(undefined)); };
      if (this.undrawn.has(key)) walk(); else timer = setTimeout(walk, WALK_AFTER_MS);
    }).then(tree => { if (tree && !done) { this.undrawn.delete(key); this.undrawn.add(key); if (this.undrawn.size > 256) this.undrawn.delete(this.undrawn.values().next().value!); } return tree; }) : undefined;
    try {
      const asked = (async () => {
        const results: RecordValue[] = [];
        for (let index = 0; index < queries.length; index += 4) {
          const replies = queries.slice(index, index + 4).map(query => withheld(send("Accessibility.queryAXTree", { ...root, ...query })));
          releaseRoleQueries(send, root);
          results.push(...await Promise.all(replies));
        }
        return results;
      })();
      if (!walked) return { results: await asked };
      void asked.catch(() => undefined);
      // A cross-site frame tests hits in its own document only, so it would take a click on content its hidden owner
      // keeps from view; such a frame holds no actionable target.
      return { results: await Promise.race([asked, walked.then(async tree => !tree ? this.directory.owner(frame) === null ? Promise.reject(new EngineError("stale_target")) : await asked : await this.shown(context, frame) ? byRole(tree) : [])]) };
    }
    catch (error) {
      if (!(error instanceof EngineError) || error.code !== "search_incomplete" || error.detail) throw error;
    } finally { done = true; clearTimeout(timer); }
    if (!await this.shown(context, frame)) return {};
    const tree = await walkAXTree(send, frame.frameId);
    if (!tree) return { unanswered: `${this.directory.owner(frame) !== undefined ? "An embedded frame" : "The page"} did not answer the accessibility search within ${AX_QUERY_MS / 1000} s.` };
    return { results: byRole(tree) };
  }
  /** Roles worth asking Chromium for, or undefined for all of them: each it is asked for walks the whole page. */
  private async rolesPresent(send: (method: string, params: RecordValue) => Promise<RecordValue>, root: { backendNodeId: number }): Promise<Set<string> | undefined> {
    const objectId = string(object((await send("DOM.resolveNode", root)).object).objectId);
    if (!objectId) return undefined;
    try {
      const found = object((await send("Runtime.callFunctionOn", { objectId, returnByValue: true, silent: true, functionDeclaration: ROLES_PRESENT })).result).value;
      return Array.isArray(found) ? new Set(found.map(String)) : undefined;
    } finally { void send("Runtime.releaseObject", { objectId }).catch(() => undefined); }
  }
  /** Whether the frame's owner shows (checkVisibility: no hidden visibility, display or content-visibility on its path). */
  private async shown(context: CommandContext, frame: EnginePageStamp): Promise<boolean> {
    const parent = this.directory.owner(frame);
    if (parent === null) return false;
    if (!parent) return true;
    const base = this.directory.binding(parent, 1);
    const owner = await context.read(() => this.sendBinding(base, "DOM.getFrameOwner", { frameId: frame.frameId }));
    if (!Number.isSafeInteger(owner.backendNodeId)) return true;
    const resolved = await context.read(() => this.sendBinding(base, "DOM.resolveNode", { backendNodeId: owner.backendNodeId }));
    const objectId = string(object(resolved.object).objectId);
    if (!objectId) return true;
    try {
      const result = await context.read(() => this.sendBinding(base, "Runtime.callFunctionOn", { objectId, returnByValue: true, silent: true,
        functionDeclaration: "function(){return this.checkVisibility({visibilityProperty:true,contentVisibilityAuto:true});}" }));
      return object(result.result).value !== false;
    } finally { void this.sendBinding(base, "Runtime.releaseObject", { objectId }).catch(() => undefined); }
  }
  private async rendered(context: CommandContext, frame: EnginePageStamp): Promise<boolean> {
    const parent = this.directory.owner(frame);
    if (parent === null) return false;
    if (!parent) return true;
    const base = this.directory.binding(parent, 1);
    const owner = await context.read(() => this.sendBinding(base, "DOM.getFrameOwner", { frameId: frame.frameId }));
    if (!Number.isSafeInteger(owner.backendNodeId)) return true;
    try {
      const model = object((await context.read(() => this.sendBinding(base, "DOM.getBoxModel", { backendNodeId: owner.backendNodeId }))).model);
      // The frame draws only inside its owner's content box. A tracking sandbox frame styled 0x0 keeps its default
      // 2 px border, so its border box is 4x4 while its content box is empty, and its accessibility search never answers.
      const content = Array.isArray(model.content) && model.content.length === 8 && model.content.every(value => typeof value === "number" && Number.isFinite(value)) ? model.content as number[] : undefined;
      if (content) {
        const xs = content.filter((_, index) => index % 2 === 0), ys = content.filter((_, index) => index % 2 === 1);
        return Math.max(...xs) - Math.min(...xs) > 0 && Math.max(...ys) - Math.min(...ys) > 0;
      }
      return Number(model.width) > 0 && Number(model.height) > 0;
    } catch (error) {
      // Chromium answers "Could not compute box model" for an owner that is not rendered.
      if (/box model/i.test(String((error as Error | undefined)?.message))) return false;
      throw error;
    }
  }
  async document(context: CommandContext, frame: EnginePageStamp): Promise<NodeBinding> {
    const base = this.directory.binding(frame, 1);
    const nodeId = await this.documentRoot(context, frame, base);
    const described = await context.read(() => this.sendBinding(base, "DOM.describeNode", { nodeId }));
    return this.directory.binding(frame, Number(object(described.node).backendNodeId));
  }
  /** The backend id of a frame's document, which no other read takes back. */
  private async documentNode(context: CommandContext, frame: EnginePageStamp, base: NodeBinding): Promise<number> {
    const parent = this.directory.parent(frame);
    const own = !parent || this.directory.route(this.directory.binding(parent, 1)) !== this.directory.route(base);
    // DOM.getDocument is a CDP-session root, not necessarily this frame's document.
    const document = own ? object((await context.read(() => this.sendBinding(base, "DOM.getDocument", { depth: 0 }))).root) : await (async () => {
      const owner = await context.read(() => this.sendBinding(base, "DOM.getFrameOwner", { frameId: frame.frameId }));
      const described = await context.read(() => this.sendBinding(base, "DOM.describeNode", { backendNodeId: owner.backendNodeId, depth: 1 }));
      return object(object(described.node).contentDocument);
    })();
    const id = Number(document.backendNodeId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new EngineError("search_incomplete");
    return id;
  }
  private async documentRoot(context: CommandContext, frame: EnginePageStamp, base: NodeBinding): Promise<number> {
    // DOM.getDocument is a CDP-session root, not necessarily this frame's document.
    const document = await context.read(() => this.sendBinding(base, "DOM.getDocument", { depth: 0 }));
    const parent = this.directory.parent(frame);
    if (!parent || this.directory.route(this.directory.binding(parent, 1)) !== this.directory.route(base)) {
      const id = Number(object(document.root).nodeId);
      if (!Number.isSafeInteger(id) || id <= 0) throw new EngineError("search_incomplete");
      return id;
    }
    const content = await this.documentNode(context, frame, base);
    const pushed = await context.read(() => this.sendBinding(base, "DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: [content] }));
    const id = Number(Array.isArray(pushed.nodeIds) ? pushed.nodeIds[0] : undefined);
    if (!Number.isSafeInteger(id) || id <= 0) throw new EngineError("search_incomplete");
    return id;
  }
  async inspect(context: CommandContext, binding: NodeBinding, options: { editable?: boolean; actionable?: boolean; allowSensitive?: boolean; pointer?: boolean } = {}): Promise<TargetResolverFacts> {
    const resolved = await context.read(() => this.sendBinding(binding, "DOM.resolveNode", { backendNodeId: binding.backendNodeId }));
    const objectId = string(object(resolved.object).objectId);
    if (!objectId) throw new EngineError("stale_target", undefined, REMOVED);
    try {
      const result = await context.read(() => this.sendBinding(binding, "Runtime.callFunctionOn", {
        objectId, functionDeclaration: fieldInspection, arguments: [{value:options.pointer===true}], returnByValue: true, silent: true, throwOnSideEffect: true,
      }));
      if (result.exceptionDetails) throw new EngineError("evidence_unavailable");
      const facts = object(object(result.result).value);
      for (const key of ["sensitive", "connected", "disabled", "visible", "editable", "readonly", "focused"]) {
        if (typeof facts[key] !== "boolean") throw new EngineError("evidence_unavailable");
      }
      if (facts.sensitive && options.allowSensitive !== true) throw new EngineError("sensitive_target");
      if (options.pointer && typeof facts.pointerInView !== "boolean") throw new EngineError("evidence_unavailable");
      if (!facts.connected) throw new EngineError("stale_target", undefined, REMOVED);
      if (options.actionable !== false) {
        if (facts.disabled) throw new EngineError("target_not_editable", NOT_YET, "The element is disabled.");
        // Keys and text go where the page's keyboard focus is, as a person's do: a code editor (VS Code web, Monaco,
        // CodeMirror) types through a focused input it keeps invisible. A hidden field without focus is still refused.
        if (!facts.visible && !(facts.focused && !options.pointer)) throw new EngineError("target_not_editable", NOT_YET, "The element is hidden or has no size.");
        if (options.editable !== false && !facts.editable) throw new EngineError("target_not_editable", undefined, "The element does not take typed text; target its text field.");
        if (options.editable !== false && facts.readonly) throw new EngineError("target_not_editable", NOT_YET, "The field is read-only.");
      }
      // Internal effect verification needs the exact non-sensitive value. Public
      // observations redact independently; these facts never form an output view.
      const verifiedValue = !facts.sensitive && typeof facts.value === "string" ? facts.value : undefined;
      const bbox = object(facts.bbox), part = object(facts.lines);
      const line = options.pointer && typeof part.left === "number" ? object(object((await context.read(() => this.sendBinding(binding, "Runtime.callFunctionOn", { objectId, functionDeclaration: TEXT_LINE,
        arguments: [part.left, part.top, part.right, part.bottom].map(value => ({ value })), returnByValue: true, silent: true }))).result).value) : {};
      if (typeof line.shown === "boolean") facts.pointerInView = line.shown;
      return {
        sensitive: Boolean(facts.sensitive), editable: Boolean(facts.editable), connected: Boolean(facts.connected), disabled: Boolean(facts.disabled),
        readonly: Boolean(facts.readonly), visible: Boolean(facts.visible), focused: Boolean(facts.focused),
        ...(typeof facts.tag === "string" ? { tag: facts.tag } : {}),
        ...(typeof facts.type === "string" ? { type: facts.type } : {}),
        ...(typeof facts.checked === "boolean" ? { checked: facts.checked } : {}),
        ...(facts.checkable === true ? { checkable: true } : {}),
        ...(typeof facts.ariaDisabled === "boolean" ? { ariaDisabled: facts.ariaDisabled } : {}),
        ...(typeof facts.selected === "boolean" ? { selected: facts.selected } : {}),
        ...(typeof facts.multiple === "boolean" ? { multiple: facts.multiple } : {}),
        ...(typeof facts.pointerInView === "boolean" ? { pointerInView: facts.pointerInView } : {}),
        ...(facts.drawn === true ? { drawn: true } : {}),
        ...(typeof facts.selectionStart === "number" ? { selectionStart: facts.selectionStart } : {}),
        ...(typeof facts.selectionEnd === "number" ? { selectionEnd: facts.selectionEnd } : {}),
        ...(typeof bbox.x === "number" && typeof bbox.y === "number" && typeof bbox.width === "number" && typeof bbox.height === "number"
          ? { bbox: { x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height } } : {}),
        ...(typeof line.x === "number" && typeof line.y === "number" && typeof line.width === "number" && typeof line.height === "number"
          ? { line: { x: line.x, y: line.y, width: line.width, height: line.height } } : {}),
        ...(verifiedValue !== undefined ? { value: verifiedValue } : {}),
      };
    } finally { void this.sendBinding(binding, "Runtime.releaseObject", { objectId }).catch(() => undefined); }
  }
  async focused(context: CommandContext, page: EnginePageStamp, inspection: { editable?: boolean; actionable?: boolean; allowSensitive?: boolean } = { editable: false }): Promise<NodeBinding> {
    this.directory.binding(page, 1);
    // One element of the page has the focus, whatever its frames hold: the page's own document first, and no further once found.
    for (const frame of this.directory.frames(page.pageId)) {
      const base = this.directory.binding(frame, 1);
      const root = await this.documentRoot(context, frame, base);
      const result = await context.read(() => this.sendBinding(base, "DOM.querySelector", { nodeId: root, selector: ":focus" }));
      if (!result.nodeId) continue;
      const described = await context.read(() => this.sendBinding(base, "DOM.describeNode", { nodeId: result.nodeId }));
      let node = object(described.node);
      // Document :focus is retargeted to a shadow host. Follow authored roots
      // through native DOM identities, including closed roots, to the actual leaf.
      for(let depth=0;depth<32;depth++){
        const shadows=array(node.shadowRoots).filter(root=>root.shadowRootType==='open'||root.shadowRootType==='closed');
        if(!shadows.length)break;
        if(shadows.length!==1)throw new EngineError('search_incomplete');
        const shadow=shadows[0]!;
        let nodeId=Number(shadow.nodeId);
        if(!Number.isSafeInteger(nodeId)||nodeId<=0){
          const backendNodeId=Number(shadow.backendNodeId);
          if(!Number.isSafeInteger(backendNodeId)||backendNodeId<=0)throw new EngineError('search_incomplete');
          const pushed=await context.read(()=>this.sendBinding(base,'DOM.pushNodesByBackendIdsToFrontend',{backendNodeIds:[backendNodeId]}));
          nodeId=Number(Array.isArray(pushed.nodeIds)?pushed.nodeIds[0]:undefined);
          if(!Number.isSafeInteger(nodeId)||nodeId<=0)throw new EngineError('search_incomplete');
        }
        const focused=await context.read(()=>this.sendBinding(base,'DOM.querySelector',{nodeId,selector:':focus'}));
        if(!focused.nodeId)break;
        const leaf=await context.read(()=>this.sendBinding(base,'DOM.describeNode',{nodeId:focused.nodeId}));
        node=object(leaf.node);
        if(depth===31)throw new EngineError('search_incomplete');
      }
      if (node.localName === "iframe" || node.localName === "frame") continue;
      const binding = this.directory.binding(frame, Number(node.backendNodeId));
      const facts = await this.inspect(context, binding, inspection);
      if (facts.focused) return binding;
    }
    throw new EngineError("not_found");
  }
  isSearchIncomplete(): boolean { return this.pendingAttachmentsCount() > 0 || this.pendingFrameCount() > 0; }
  /** Whether a frame that came a moment ago may still show something. */
  isSettling(): boolean { return this.pendingAttachmentsCount() > 0 || this.freshFrameCount() > 0; }
}
