// What a click at a point presses, told before anything is sent: the control as an observation lists it, so an approval
// can name the button and a later click can be held to it.
import { EngineError, type EnginePageStamp, type EngineStepFacts } from "@newton-browser/core";
import { readingFunction } from "./capture-marks.ts";
import type { CommandContext } from "./command-context.ts";
import type { NodeBinding, PageDirectory } from "./page-directory.ts";

type RecordValue = Record<string, unknown>;
const object = (value: unknown): RecordValue => value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
const string = (value: unknown): string => typeof value === "string" ? value : "";
const array = (value: unknown): RecordValue[] => Array.isArray(value) ? value.map(object) : [];
const words = (value: unknown): string => string(value).replace(/\s+/gu, " ").trim();

/** Roles named as what a point hit, innermost first, before falling back to the nearest named node. */
export const HIT_CONTROL_ROLES = new Set(["button", "link", "checkbox", "radio", "switch", "menuitem", "menuitemcheckbox", "menuitemradio", "tab", "option",
  "combobox", "textbox", "searchbox", "slider", "spinbutton", "treeitem", "row", "gridcell", "columnheader", "rowheader", "listitem"]);
const CLOSED_ROOT_MS = 1_000, CLOSED_ROOT_CONTROLS = 8;

export type Pressed = Readonly<{ control: NodeBinding; hit: NonNullable<EngineStepFacts["hit"]> }>;
export type PressedDeps = Readonly<{
  directory: PageDirectory;
  send: (binding: NodeBinding, method: string, params: RecordValue) => Promise<RecordValue>;
  world: (binding: NodeBinding) => Promise<number>;
  near: (binding: NodeBinding) => Promise<string>;
  origin: (frameId: string) => string | undefined;
}>;

/** The element that takes a click at x, y of the frame, or on the control a capture's last find settled on: the innermost
 * control, or box with a hand pointer of its own, around it. `closed`: a component whose inside only the browser sees. */
const pressExpression = (from: { x: number; y: number } | { captureId: string }): string => `${readingFunction("press", "id,x,y", String.raw`
  const at=id===null?top(x,y):world.get(id)?.kept?.element;
  if(!at)return {state:'none'};
  const keep=(element,label)=>{globalThis.newtonPressed={element,label,at};};
  if(id===null&&isFrame(at)){
    const rect=at.getBoundingClientRect(),style=getComputedStyle(at);
    keep(at);
    if(Math.abs(at.offsetWidth-rect.width)>1||Math.abs(at.offsetHeight-rect.height)>1)return {state:'none'};
    return {state:'frame',x:rect.left+at.clientLeft+parseFloat(style.paddingLeft),y:rect.top+at.clientTop+parseFloat(style.paddingTop)};
  }
  // What only takes the focus from a script (a page's main part) is not pressed.
  const PRESSED=CONTROL.replace('[tabindex]','[tabindex]:not([tabindex="-1"])'),own=node=>node.matches(PRESSED);
  let element=at,pressable=false;
  for(let node=at,depth=0;node&&depth<256&&node!==document.body&&node!==document.documentElement;depth++,node=parent(node)){
    const outer=parent(node);
    if(own(node)||points(node)&&!(outer&&points(outer))){element=node;pressable=true;break;}
  }
  const label=element.tagName==='LABEL'&&element.control||null;
  keep(element,label);
  return {state:'found',pressable,closed:at.tagName.includes('-')&&!at.shadowRoot,label:!!label,words:field(element)?'':clean(element.innerText||'',120)};`)}(${"captureId" in from ? `${JSON.stringify(from.captureId)},0,0` : `null,${from.x},${from.y}`})`;

/** What a click at a point of the page's viewport presses, looked up through its frames. */
export async function pressedAt(context: CommandContext, page: EnginePageStamp, x: number, y: number, deps: PressedDeps): Promise<Pressed> {
  let frame = page;
  for (let depth = 0; depth < 8; depth++) {
    const found = await ask(context, frame, { x, y }, deps);
    if (found.state !== "frame") return name(context, page, frame, found, { x, y }, deps);
    const { frameId } = await kept(context, frame, "element", deps), child = deps.directory.frames(page.pageId).find(item => item.frameId === frameId);
    if (!child) break;
    x -= Number(found.x); y -= Number(found.y); frame = child;
  }
  throw nothing();
}
/** What a click on the control a capture's last find settled on, in `frame`, presses: for one that is out of view now. */
export async function pressedMark(context: CommandContext, page: EnginePageStamp, frame: EnginePageStamp, captureId: string, deps: PressedDeps): Promise<Pressed> {
  return name(context, page, frame, await ask(context, frame, { captureId }, deps), undefined, deps);
}

const nothing = (): EngineError => new EngineError("not_found", undefined, "The page does not say what is at this point; take a new screenshot.");

async function ask(context: CommandContext, frame: EnginePageStamp, from: { x: number; y: number } | { captureId: string }, deps: PressedDeps): Promise<RecordValue> {
  const binding = deps.directory.binding(frame, 1), contextId = await context.read(() => deps.world(binding));
  return object(object((await context.read(() => deps.send(binding, "Runtime.evaluate", { expression: pressExpression(from), contextId, returnByValue: true, silent: true }))).result).value);
}
async function kept(context: CommandContext, frame: EnginePageStamp, part: "element" | "label" | "at", deps: PressedDeps): Promise<{ frameId: string; binding: NodeBinding }> {
  const binding = deps.directory.binding(frame, 1), contextId = await context.read(() => deps.world(binding));
  const objectId = string(object((await context.read(() => deps.send(binding, "Runtime.evaluate", { expression: `globalThis.newtonPressed?.${part}`, contextId, silent: true }))).result).objectId);
  if (!objectId) throw nothing();
  const node = object((await context.read(() => deps.send(binding, "DOM.describeNode", { objectId }))).node);
  void deps.send(binding, "Runtime.releaseObject", { objectId }).catch(() => undefined);
  return { frameId: string(node.frameId), binding: deps.directory.binding(frame, Number(node.backendNodeId)) };
}

async function name(context: CommandContext, page: EnginePageStamp, frame: EnginePageStamp, found: RecordValue, point: { x: number; y: number } | undefined, deps: PressedDeps): Promise<Pressed> {
  if (found.state !== "found") throw nothing();
  const { directory } = deps, said = words(found.words), origin = frame.frameId === page.frameId ? undefined : deps.origin(frame.frameId);
  const tell = async (control: NodeBinding, role: string, title: string): Promise<Pressed> => {
    const near = title ? "" : await deps.near(control);
    return { control, hit: { role: role.slice(0, 80) || "generic", name: title.slice(0, 120), ...(near ? { near } : {}), ...(origin ? { frame: origin } : {}) } };
  };
  const listed = (node: RecordValue): boolean => node.ignored !== true && Number.isSafeInteger(node.backendDOMNodeId) && HIT_CONTROL_ROLES.has(string(object(node.role).value));
  const tellNode = (node: RecordValue) => tell(directory.binding(frame, Number(node.backendDOMNodeId)), string(object(node.role).value), words(object(node.name).value));
  const around = async (binding: NodeBinding) => {
    const nodes = array((await context.read(() => deps.send(binding, "Accessibility.getPartialAXTree", { backendNodeId: binding.backendNodeId, fetchRelatives: true }))).nodes);
    const byId = new Map(nodes.map(node => [string(node.nodeId), node])), self = nodes.find(node => node.backendDOMNodeId === binding.backendNodeId);
    let outer = self;
    for (let depth = 0; outer && !listed(outer) && depth < 24; depth++) outer = byId.get(string(outer.parentId));
    return { self, outer: outer && listed(outer) ? outer : undefined };
  };
  // A click on a label is one on its field.
  if (found.label === true) {
    const { self } = await around((await kept(context, frame, "label", deps)).binding);
    if (self && listed(self)) return tellNode(self);
  }
  if (found.closed === true) {
    const inside = await closedControls(context, (await kept(context, frame, "at", deps)).binding, point, listed, deps);
    if (inside.length === 1) return tellNode(inside[0]!);
  }
  const { binding } = await kept(context, frame, "element", deps);
  const { self, outer } = await around(binding);
  // The control around a part that is pressed on its own (the cross on a tab) is not what the click is for, unless the
  // part repeats its name, or says nothing inside a button, which has no such parts.
  if (outer && (outer === self || found.pressable !== true || (said ? said === words(object(outer.name).value) : object(outer.role).value === "button"))) return tellNode(outer);
  return tell(binding, self?.ignored === true ? "" : string(object(self?.role).value), (self?.ignored === true ? "" : words(object(self?.name).value)) || (found.pressable === true ? said : ""));
}

/** The controls a component with a closed shadow root shows, at the point when there is one. */
async function closedControls(context: CommandContext, host: NodeBinding, point: { x: number; y: number } | undefined, listed: (node: RecordValue) => boolean, deps: PressedDeps): Promise<RecordValue[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Chrome may hold this back for a frame it is not drawing.
  const late = new Promise<RecordValue>(resolve => { timer = setTimeout(() => resolve({}), CLOSED_ROOT_MS); });
  const asked = deps.send(host, "Accessibility.queryAXTree", { backendNodeId: host.backendNodeId }).catch(() => ({} as RecordValue));
  const controls = array((await context.read(() => Promise.race([asked, late])).finally(() => clearTimeout(timer))).nodes).filter(listed);
  if (!point || controls.length > CLOSED_ROOT_CONTROLS) return controls;
  const shown = await Promise.all(controls.map(async node => {
    const binding = { ...host, backendNodeId: Number(node.backendDOMNodeId) };
    const objectId = string(object((await context.read(() => deps.send(binding, "DOM.resolveNode", { backendNodeId: binding.backendNodeId }))).object).objectId);
    if (!objectId) return false;
    const reply = await context.read(() => deps.send(binding, "Runtime.callFunctionOn", { objectId, returnByValue: true, silent: true, arguments: [{ value: point.x }, { value: point.y }],
      functionDeclaration: "function(x,y){const r=this.getBoundingClientRect();return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;}" }));
    void deps.send(binding, "Runtime.releaseObject", { objectId }).catch(() => undefined);
    return object(reply.result).value === true;
  }));
  return controls.filter((_node, index) => shown[index]);
}
