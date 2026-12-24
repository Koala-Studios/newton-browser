import { readableName, type EngineFieldView } from '@newton-browser/core';
import {unicodeBoundary} from './document-reader.ts';
import {sensitiveField} from './native-sensitive-regions.ts';

type Ax = Record<string, unknown>;
const object = (value: unknown): Ax => value && typeof value === 'object' && !Array.isArray(value) ? value as Ax : {};
const text = (value: unknown): string => typeof value === 'string' ? value : '';
const list = (value: unknown): Ax[] => Array.isArray(value) ? value.map(object) : [];
const roles = new Set(['button','link','textbox','searchbox','combobox','checkbox','radio','switch','menuitem','tab','option','slider','spinbutton','listbox','textarea']);
/** Chromium exposes <summary> under an internal role; it toggles like a button and reports expanded. */
export const axRole = (node: Ax): string => { const role = text(object(node.role).value); return role === 'DisclosureTriangle' ? 'button' : role; };
const contextRoles = new Set(['dialog','alertdialog','form','row','listitem','group','radiogroup','tabpanel','region']);

const trackingParameter=/^(utm_[a-z]+|fbclid|gclid|gbraid|wbraid|msclkid|mc_[a-z]+|_ga|_gl|_hsenc|_hsmi|ref_src|igshid|si|pr_[a-z_]+)$/i;
/** A link's destination without click-tracking parameters; the ref, not this text, is what gets acted on. */
function compactHref(url: URL): string {
  for(const key of [...url.searchParams.keys()])if(trackingParameter.test(key))url.searchParams.delete(key);
  return url.href.length>256?url.origin+url.pathname.slice(0,200)+(url.search?'?…':''):url.href;
}

/** `held` is what the field holds: only showHeld puts it in the view, once it knows the field is not a secret one. */
export type AXControl={backendNodeId:number;held?:string;view:Omit<EngineFieldView,'ref'>};
const valued=new Set(['textbox','searchbox','combobox','spinbutton','slider']);
const HELD_CHARS=80,HELD_FIELDS=64;
/** Gives the first fields that hold something their value, cut to a line. A password, code or card field, or one that
 * cannot be looked at, goes without. */
export async function showHeld<T extends {held?:string|undefined;view:object}>(items:readonly T[],describe:(item:T)=>Promise<Ax>):Promise<void>{
  await Promise.all(items.filter(item=>item.held).slice(0,HELD_FIELDS).map(async item=>{
    const node=object((await describe(item).catch(()=>({} as Ax))).node),held=item.held!;
    if(!sensitiveField(node.attributes))item.view={...item.view,value:held.length>HELD_CHARS?`${held.slice(0,unicodeBoundary(held,HELD_CHARS))}…`:held};
  }));
}
/** Project relationships from AX evidence without per-control geometry reads. A scope holding a frame is
 * incomplete here unless the caller reads that frame's document too (followsFrames). */
export function readAXControls(raw: readonly Ax[], scopeBackendNodeId?: number, followsFrames = false): {
  controls: AXControl[]; incomplete: boolean; foundScope: boolean;
} {
  let incomplete = raw.length > 20_000;
  const nodes=raw.slice(0,20_000);
  const byId=new Map(nodes.filter(node=>typeof node.nodeId==='string').map(node=>[String(node.nodeId),node]));
  const byBackend=new Map(nodes.filter(node=>Number.isSafeInteger(node.backendDOMNodeId)).map(node=>[Number(node.backendDOMNodeId),node]));
  const parent=new Map<string,string>();
  for(const node of nodes) {
    if(typeof node.nodeId!=='string')continue;
    if(typeof node.parentId==='string')parent.set(node.nodeId,node.parentId);
    if(Array.isArray(node.childIds))for(const id of node.childIds)if(typeof id==='string')parent.set(id,node.nodeId);
  }
  let selected: Set<Ax>|undefined;
  if(scopeBackendNodeId!==undefined) {
    const root=byBackend.get(scopeBackendNodeId);
    if(!root)return {controls:[],incomplete,foundScope:false};
    selected=new Set([root]);
    // Parent associations also support partial AX payloads lacking childIds.
    const children=new Map<string,Ax[]>();
    for(const [id,parentId] of parent) {
      const node=byId.get(id);if(!node)continue;
      const siblings=children.get(parentId)??[];siblings.push(node);children.set(parentId,siblings);
    }
    const queue=[root];
    for(let index=0;index<queue.length;index++)for(const child of children.get(text(queue[index]!.nodeId))??[]) {
      if(selected.has(child))continue;selected.add(child);queue.push(child);
    }
  }
  // Names and descriptions as they read: a name copied from here is what a semantic target compares.
  const bounded=(value: unknown,limit=256):string=>{
    const safe=readableName(text(value));if(safe.length>limit)incomplete=true;return safe.slice(0,limit);
  };
  const controls: AXControl[]=[];
  const relatedText=(root:Ax):string=>{
    const queue=[root],seen=new Set<Ax>();const parts:string[]=[];
    for(let i=0;i<queue.length;i++) {
      if(seen.size>=256){incomplete=true;break;}
      const item=queue[i]!;if(seen.has(item))continue;seen.add(item);
      const role=axRole(item);
      if(roles.has(role))continue;
      if(role==='StaticText'){parts.push(text(object(item.name).value));continue;}
      if(Array.isArray(item.childIds))for(const id of item.childIds) {const child=byId.get(String(id));if(child)queue.push(child);else incomplete=true;}
    }
    return parts.join(' ');
  };
  for(const node of nodes) {
    if(selected&&!selected.has(node))continue;
    const role=axRole(node);
    if(selected&&!followsFrames&&['Iframe','iframe'].includes(role))incomplete=true;
    if(node.ignored||!roles.has(role)||!Number.isSafeInteger(node.backendDOMNodeId)||Number(node.backendDOMNodeId)<=0)continue;
    const props=list(node.properties);
    const property=(name:string)=>object(props.find(entry=>entry.name===name)?.value);
    const boolean=(name:string)=>typeof property(name).value==='boolean'?property(name).value as boolean:undefined;
    const ancestors:{role:string;name:string}[]=[];
    const seen=new Set<string>();let id=parent.get(text(node.nodeId));
    while(id) {
      if(seen.has(id)||seen.size>=128){incomplete=true;break;}seen.add(id);
      const ancestor=byId.get(id);if(!ancestor)break;
      const rawRole=text(object(ancestor.role).value);
      const ancestorRole=rawRole==='LayoutTableRow'?'row':rawRole;
      if(contextRoles.has(ancestorRole)) {
        const name=bounded(object(ancestor.name).value);
        if(name)ancestors.push({role:ancestorRole,name});
      }
      if(selected&&scopeBackendNodeId===ancestor.backendDOMNodeId)break;
      id=parent.get(id);
    }
    if(ancestors.length>3)incomplete=true;
    const validation:string[]=[];
    for(const related of list(property('errormessage').relatedNodes)) {
      const error=byBackend.get(Number(related.backendDOMNodeId));
      const message=bounded(text(related.text)||(error?(text(object(error.name).value)||relatedText(error)):''));
      if(!message)incomplete=true;
      if(message&&!validation.includes(message))validation.push(message);
    }
    if(validation.length>4)incomplete=true;
    const rawChecked=property('checked').value;
    const checked=rawChecked==='true'?true:rawChecked==='false'?false:rawChecked;
    const selectedValue=boolean('selected'),expanded=boolean('expanded'),required=boolean('required');
    const invalid=property('invalid').value;
    const description=bounded(object(node.description).value);
    let href:string|undefined;
    const destination=property('url').value;
    if(typeof destination==='string') {
      try {const url=new URL(destination);if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password)href=bounded(compactHref(url),2048);}catch{/* malformed page URL is not an actionable destination */}
    }
    // Only true states are listed: repeating false on every control crowds the budget.
    const held=valued.has(role)?readableName(String(object(node.value).value??'')):'';
    controls.push({backendNodeId:Number(node.backendDOMNodeId),...(held?{held}:{}),view:{role,name:bounded(object(node.name).value),...(boolean('readonly')===true?{readonly:true}:{}),...(boolean('disabled')===true?{disabled:true}:{}),
      ...(typeof checked==='boolean'||checked==='mixed'?{checked}:{}),
      ...(selectedValue===undefined?{}:{selected:selectedValue}),...(expanded===undefined?{}:{expanded}),...(required===true?{required}:{}),
      ...(href===undefined?{}:{href}),...(ancestors.length?{context:ancestors.slice(0,3).reverse()}:{}),
      ...(invalid===undefined||invalid===false||invalid==='false'?{}:{invalid:true}),
      ...(validation.length?{validation:validation.slice(0,4)}:{}),...(description?{description}:{})}});
  }
  return {controls,incomplete,foundScope:true};
}
