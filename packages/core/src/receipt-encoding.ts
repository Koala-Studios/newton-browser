import { EngineError, type EngineReceipt, type EngineObservation } from "./command-contract.ts";

/** The reader and final encoder share this exact escaped MCP result envelope. */
export function encodeEngineResult(value: unknown, maxBytes?: number) {
  let safe=value;
  let image: {type:'image';data:string;mimeType:string}|undefined;
  if(value&&typeof value==='object'&&!Array.isArray(value)&&'observation' in value) {
    const record=value as Record<string,unknown>,observation=record.observation as EngineObservation;
    if(observation&&(observation.state==='available'||observation.state==='incomplete')) {
      const {imageData,...rest}=observation;
      safe={...record,observation:rest};
      if(typeof imageData==='string'&&typeof observation.mimeType==='string')image={type:'image',data:imageData,mimeType:observation.mimeType};
    }
  }
  const content: ({type:'text';text:string}|{type:'image';data:string;mimeType:string})[]=[...(image?[image]:[]),{type:'text',text:JSON.stringify(safe)}];
  const result={resultType:'complete' as const,content};
  if(maxBytes!==undefined&&Buffer.byteLength(JSON.stringify(result),'utf8')>maxBytes)throw new EngineError('output_budget');
  return result;
}

export interface EngineObservationBudget {
  readonly maxBytes: number;
  fits(observation: EngineObservation): boolean;
  /** The exact encoded size, when it is the plain result envelope. */
  bytes?(observation: EngineObservation): number;
}
function observationBudget(maxBytes:number,envelope:Record<string,unknown>):EngineObservationBudget {
  const bytes=(observation:EngineObservation)=>Buffer.byteLength(JSON.stringify(encodeEngineResult({...envelope,observation})),'utf8');
  return Object.freeze({maxBytes,bytes,fits:(observation:EngineObservation)=>bytes(observation)<=maxBytes});
}
export function readObservationBudget(maxBytes:number):EngineObservationBudget {
  return observationBudget(maxBytes,{nextCommandId:Number.MAX_SAFE_INTEGER});
}
export function receiptObservationBudget(maxBytes:number,envelope:Omit<EngineReceipt,'observation'>):EngineObservationBudget {
  return observationBudget(maxBytes,envelope);
}
export function asObservationBudget(value:number|EngineObservationBudget):EngineObservationBudget {
  return typeof value==='number'?readObservationBudget(value):value;
}

/** Mandatory receipts survive an unexpected optional-reader contract violation. */
export function encodeEngineReceipt(receipt: EngineReceipt, maxBytes: number, compact = false) {
  // maxBytes bounds the text; the picture an action asked for has its own bound.
  const size = (value: ReturnType<typeof encodeEngineResult>) => Buffer.byteLength(JSON.stringify({ ...value, content: value.content.filter(part => part.type !== "image") }));
  const encode = (value: EngineReceipt) => encodeEngineResult(compact ? compactResult(value) : value);
  let result = encode(receipt);
  // The reader must choose its output before allocating refs. Never silently drop published refs here.
  if (size(result) > maxBytes) {
    // One that says why there is none keeps its reason, in the short.
    const { observation } = receipt;
    result = encode({ ...receipt, observation: { state: "unavailable", errorCode: observation.state === "unavailable" ? observation.errorCode : "output_budget" } });
  }
  if (size(result) > maxBytes) throw new EngineError("output_budget");
  return result;
}

type Facts = Record<string, unknown>;
const isFacts = (value: unknown): value is Facts => Boolean(value && typeof value === "object" && !Array.isArray(value));
const CLEAN = { dispatch: ["acknowledged", "not_started"], postcondition: ["met", "not_requested"] };

/** A tool result's value without what a model reading it has no use for: page stamps beyond the page's ID, what the
 * picture beside it already says, and the steps of a completed command that only say they ran. Anything short of a clean
 * completion keeps every step whole. For a client whose model reads the results directly; an embedding host, which may
 * check a receipt step by step, gets the full one. */
export function compactResult(value: unknown): unknown {
  if (!isFacts(value)) return value;
  const { page, steps, observation, ...rest } = value;
  const pageId = isFacts(page) ? page.pageId : undefined;
  if (rest.state === "finished" && rest.reason !== undefined) delete rest.state;
  const told = Array.isArray(steps) ? tellingSteps(value, steps) : undefined;
  return { ...rest, ...(page === undefined ? {} : { page: stampless(page) }), ...(told === undefined ? {} : { steps: told }),
    ...(observation === undefined ? {} : { observation: compactObservation(observation, pageId) }) };
}
const stampless = (page: unknown): unknown => {
  if (!isFacts(page)) return page;
  const { frameId: _frame, documentGeneration: _generation, ...rest } = page;
  return rest;
};
function tellingSteps(receipt: Facts, steps: unknown[]): unknown[] | undefined {
  if (receipt.reason !== "completed" || receipt.stoppedAt !== undefined || receipt.errorCode !== undefined) return steps;
  const told = steps.flatMap(step => {
    if (!isFacts(step)) return [step];
    const { index, dispatch, postcondition, ...facts } = step;
    const clean = CLEAN.dispatch.includes(String(dispatch)) && isFacts(postcondition) && CLEAN.postcondition.includes(String(postcondition.state));
    return !clean ? [step] : Object.keys(facts).length ? [{ index, ...facts }] : [];
  });
  return told.length ? told : undefined;
}
function compactObservation(observation: unknown, receiptPageId: unknown): unknown {
  if (!isFacts(observation) || observation.state !== "available" && observation.state !== "incomplete") return observation;
  const { page, provenance, nodes, mimeType, newPages, ...rest } = observation;
  // The encoder makes the image part from these two.
  const picture = typeof observation.imageData === "string" ? { mimeType } : {};
  const samePage = isFacts(page) && page.pageId === receiptPageId;
  const empty = Array.isArray(nodes) && !nodes.length && (provenance !== undefined || typeof rest.text === "string");
  return { ...rest, ...picture, ...(page === undefined || samePage ? {} : { page: stampless(page) }), ...(nodes === undefined || empty ? {} : { nodes }),
    ...(Array.isArray(newPages) ? { newPages: newPages.map(stampless) } : {}), ...(isFacts(provenance) ? { provenance: compactProvenance(provenance) } : {}) };
}
function compactProvenance(provenance: Facts): Facts {
  const { pageId: _page, documentGeneration: _generation, clip, maskDisposition, ...rest } = provenance;
  const view = rest.viewport;
  const whole = isFacts(clip) && isFacts(view) && clip.x === 0 && clip.y === 0 && clip.width === view.width && clip.height === view.height;
  return { ...rest, ...(clip === undefined || whole ? {} : { clip }), ...(maskDisposition === "mask_not_applicable" ? {} : { maskDisposition }) };
}
