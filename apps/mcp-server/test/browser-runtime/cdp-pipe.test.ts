import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough, Writable } from "node:stream";
import { once } from "node:events";

import { CdpPipeTransport, CdpTransportError } from "../../src/browser-runtime/cdp-pipe.ts";

function frame(value: unknown): Buffer {
  return Buffer.from(`${JSON.stringify(value)}\0`, "utf8");
}

test('oversized correlated observations are drained without losing the next response',async()=>{
  for (const split of [false,true]) {
    const fromBrowser=new PassThrough(),toBrowser=new PassThrough();toBrowser.resume();
    const transport=new CdpPipeTransport(fromBrowser,toBrowser,{maxMessageBytes:100});
    const read=transport.send('Accessibility.getFullAXTree').catch(error=>error);
    const other=transport.send('Browser.getVersion');
    const oversized=frame({id:1,result:{nodes:['x'.repeat(1000)]}});
    if(split){fromBrowser.write(oversized.subarray(0,31));fromBrowser.write(oversized.subarray(31,200));assert.equal(transport.closed,false);fromBrowser.write(Buffer.concat([oversized.subarray(200),frame({id:2,result:{product:'Chrome'}})]));}
    else fromBrowser.write(Buffer.concat([oversized,frame({id:2,result:{product:'Chrome'}})]));
    assert.equal((await read).code,'cdp_message_too_large');assert.deepEqual(await other,{product:'Chrome'});
    assert.equal(transport.closed,false);assert.equal(transport.pendingRequestCount,0);transport.close();
  }
});

test('oversized mutations, events and uncorrelated responses remain terminal',async()=>{
  for(const value of [{id:1,result:{text:'x'.repeat(1000)}},{id:99,result:{text:'x'.repeat(1000)}},{method:'DOM.documentUpdated',params:{text:'x'.repeat(1000)}}]){
    const fromBrowser=new PassThrough(),toBrowser=new PassThrough();toBrowser.resume();
    const transport=new CdpPipeTransport(fromBrowser,toBrowser,{maxMessageBytes:100});
    const pending=transport.send('Input.insertText',{text:'typed'}).catch(error=>error);
    fromBrowser.write(frame(value));assert.equal((await pending).code,'cdp_message_too_large');assert.equal(transport.closed,true);
  }
});

test('EOF while draining an oversized observation rejects remaining work as incomplete',async()=>{
  const fromBrowser=new PassThrough(),toBrowser=new PassThrough();toBrowser.resume();
  const transport=new CdpPipeTransport(fromBrowser,toBrowser,{maxMessageBytes:100});
  const read=transport.send('Accessibility.getFullAXTree').catch(error=>error);
  const other=transport.send('Browser.getVersion').catch(error=>error);
  fromBrowser.write(frame({id:1,result:{text:'x'.repeat(1000)}}).subarray(0,200));fromBrowser.end();
  assert.equal((await read).code,'cdp_message_too_large');assert.equal((await other).code,'cdp_incomplete_frame');assert.equal(transport.closed,true);
});

test("a session that ends fails what it still owed, takes no more, and its late reply is not an unknown one", async () => {
  const fromBrowser = new PassThrough(), toBrowser = new PassThrough(); toBrowser.resume();
  const transport = new CdpPipeTransport(fromBrowser, toBrowser, { maxPendingRequests: 2 });
  const lost = transport.send("DOM.getDocument", {}, "frame-1").catch(error => error);
  const other = transport.send("Runtime.evaluate", {}, "frame-2");
  fromBrowser.write(frame({ method: "Target.detachedFromTarget", params: { sessionId: "frame-1" } }));
  assert.equal((await lost).code, "stale_target");
  assert.equal(transport.pendingRequestCount, 1, "a request nobody will answer no longer counts against the limit");
  assert.equal((await transport.send("DOM.enable", {}, "frame-1").catch(error => error)).code, "stale_target");
  fromBrowser.write(frame({ id: 1, result: {} }));
  fromBrowser.write(frame({ id: 2, result: { value: 2 } }));
  assert.deepEqual(await other, { value: 2 });
  assert.equal(transport.closed, false);
  fromBrowser.write(frame({ id: 1, result: {} }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(transport.closed, true, "a reply is excused once");
});

test("correlates split response frames and preserves child session routing", async () => {
  const fromBrowser = new PassThrough();
  const toBrowser = new PassThrough();
  const transport = new CdpPipeTransport(fromBrowser, toBrowser);
  const writes: Buffer[] = [];
  toBrowser.on("data", (chunk) => writes.push(Buffer.from(chunk as Buffer)));

  const pending = transport.send("Runtime.evaluate", { expression: "1" }, "child-1");
  await new Promise<void>((resolve) => setImmediate(resolve));
  const command = JSON.parse(Buffer.concat(writes).subarray(0, -1).toString("utf8"));
  assert.equal(command.method, "Runtime.evaluate");
  assert.equal(command.sessionId, "child-1");

  const response = frame({ id: command.id, result: { value: 1 } });
  fromBrowser.write(response.subarray(0, 3));
  fromBrowser.write(response.subarray(3));
  assert.deepEqual(await pending, { value: 1 });
  assert.equal(transport.pendingRequestCount, 0);
  transport.close();
});

test("parses coalesced events and responses in exact order", async () => {
  const fromBrowser = new PassThrough();
  const toBrowser = new PassThrough();
  const transport = new CdpPipeTransport(fromBrowser, toBrowser);
  const events: string[] = [];
  transport.onEvent((event) => events.push(`${event.sessionId}:${event.method}`));
  const writtenPromise = once(toBrowser, "data");
  const commandPromise = transport.send("Browser.getVersion");
  const [written] = await writtenPromise as [Buffer];
  const id = JSON.parse(written.subarray(0, -1).toString("utf8")).id;

  fromBrowser.write(Buffer.concat([
    frame({ method: "Target.attachedToTarget", sessionId: "s1", params: { waitingForDebugger: true } }),
    frame({ id, result: { protocolVersion: "1.3" } }),
    frame({ method: "Page.loadEventFired", params: {} }),
  ]));
  assert.deepEqual(await commandPromise, { protocolVersion: "1.3" });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(events, ["s1:Target.attachedToTarget", "null:Page.loadEventFired"]);
  transport.close();
});

test("accepts a coalesced chunk whose aggregate exceeds the per-frame limit", async () => {
  const fromBrowser = new PassThrough();
  const toBrowser = new PassThrough();
  const transport = new CdpPipeTransport(fromBrowser, toBrowser, { maxMessageBytes: 80 });
  const events: string[] = [];
  transport.onEvent((event) => events.push(event.method));
  fromBrowser.write(Buffer.concat([
    frame({ method: "A.first", params: { value: "x".repeat(30) } }),
    frame({ method: "A.second", params: { value: "y".repeat(30) } }),
  ]));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(transport.closed, false);
  assert.deepEqual(events, ["A.first", "A.second"]);
  transport.close();
});

test("terminally rejects unknown and duplicate completed response IDs", async () => {
  for (const duplicate of [false, true]) {
    const fromBrowser = new PassThrough();
    const toBrowser = new PassThrough();
    const writes: Buffer[] = [];
    toBrowser.on("data", (chunk) => writes.push(Buffer.from(chunk as Buffer)));
    const transport = new CdpPipeTransport(fromBrowser, toBrowser);
    const first = transport.send("A.first");
    await new Promise<void>((resolve) => setImmediate(resolve));
    const firstId = JSON.parse(Buffer.concat(writes).subarray(0, -1).toString("utf8")).id;
    if (duplicate) {
      fromBrowser.write(frame({ id: firstId, result: {} }));
      await first;
    }
    const pending = transport.send("A.pending");
    fromBrowser.write(frame({ id: duplicate ? firstId : firstId + 1000, result: {} }));
    const error = await pending.catch((value: unknown) => value);
    assert.ok(error instanceof CdpTransportError);
    assert.equal(error.code, "cdp_invalid_frame");
    assert.equal(transport.closed, true);
    if (!duplicate) await first.catch(() => {});
  }
});

test("serializes bounded event delivery, isolates rejection, and honors unsubscribe", async () => {
  const fromBrowser = new PassThrough();
  const transport = new CdpPipeTransport(fromBrowser, new PassThrough(), { maxEventQueue: 2, maxListeners: 3 });
  const order: string[] = [];
  let releaseFirst: (() => void) | undefined;
  const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
  transport.onEvent(async (event) => {
    order.push(`start:${event.method}`);
    if (event.method === "A.first") await firstGate;
    order.push(`end:${event.method}`);
  });
  transport.onEvent(() => { throw new Error("isolated listener detail"); });
  const unsubscribe = transport.onEvent((event) => { order.push(`removed:${event.method}`); });
  fromBrowser.write(frame({ method: "A.first" }));
  unsubscribe();
  fromBrowser.write(frame({ method: "A.second" }));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(order, ["start:A.first"]);
  releaseFirst?.();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(order, ["start:A.first", "end:A.first", "start:A.second", "end:A.second"]);
  assert.equal(transport.closed, false);
  transport.close();
});

test("terminally fails when the bounded event queue or listener set overflows", async () => {
  {
    const fromBrowser = new PassThrough();
    const toBrowser = new PassThrough();
    toBrowser.resume();
    const transport = new CdpPipeTransport(fromBrowser, toBrowser, { maxEventQueue: 1 });
    transport.onEvent(() => new Promise<void>(() => {}));
    const pending = transport.send("A.pending");
    fromBrowser.write(frame({ method: "A.first" }));
    fromBrowser.write(frame({ method: "A.second" }));
    fromBrowser.write(frame({ method: "A.third" }));
    const error = await pending.catch((value: unknown) => value);
    assert.ok(error instanceof CdpTransportError);
    assert.equal(error.code, "cdp_event_queue_overflow");
  }
  {
    const transport = new CdpPipeTransport(new PassThrough(), new PassThrough(), { maxListeners: 1 });
    transport.onEvent(() => {});
    transport.onEvent(() => {});
    assert.equal(transport.closed, true);
    const error = await transport.send("A.after").catch((value: unknown) => value);
    assert.ok(error instanceof CdpTransportError);
    assert.equal(error.code, "cdp_event_listener_limit");
  }
});

test("rejects malformed, oversized, and incomplete EOF without leaking frame content", async () => {
  for (const scenario of ["malformed", "oversized", "incomplete"] as const) {
    const fromBrowser = new PassThrough();
    const toBrowser = new PassThrough();
    const transport = new CdpPipeTransport(fromBrowser, toBrowser, { maxMessageBytes: 32 });
    const pending = transport.send("A.b");
    toBrowser.resume();
    if (scenario === "malformed") fromBrowser.write(Buffer.from('{"secret":"TOKEN",}\0'));
    if (scenario === "oversized") fromBrowser.write(Buffer.alloc(34, 0x61));
    if (scenario === "incomplete") fromBrowser.end(Buffer.from('{"secret":"TOKEN"'));
    const error = await pending.catch((value: unknown) => value);
    assert.ok(error instanceof CdpTransportError);
    assert.equal(error.message.includes("TOKEN"), false);
    assert.equal(transport.pendingRequestCount, 0);
  }
});

test("a page's request over the limit waits its turn, one of the browser itself does not, and a closure ends them all", async () => {
  const fromBrowser = new PassThrough();
  const toBrowser = new PassThrough();
  const sent: string[] = [];
  toBrowser.on("data", chunk => sent.push(...String(chunk).split("\0").filter(Boolean).map(text => JSON.parse(text).method)));
  const transport = new CdpPipeTransport(fromBrowser, toBrowser, { maxPendingRequests: 2 });
  const first = transport.send("A.one", {}, "page");
  const second = transport.send("A.two", {}, "page").catch((error) => error);
  const third = transport.send("A.three", {}, "page");
  const fourth = transport.send("A.four", {}, "page").catch((error) => error);
  const left = transport.send("A.left", {}, "gone").catch((error) => error);
  const browser = transport.send("Target.closeTarget").catch((error) => error);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, ["A.one", "A.two", "Target.closeTarget"]);
  fromBrowser.write(frame({ method: "Target.detachedFromTarget", params: { sessionId: "gone" } }));
  assert.equal((await left).code, "stale_target", "what waits for a session that ends is refused at once");
  fromBrowser.write(frame({ id: 1, result: { value: 1 } }));
  fromBrowser.write(frame({ id: 3, result: {} }));
  assert.deepEqual(await first, { value: 1 });
  await browser;
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, ["A.one", "A.two", "Target.closeTarget", "A.three"], "in the order they were asked");
  fromBrowser.write(frame({ id: 4, result: { value: 3 } }));
  assert.deepEqual(await third, { value: 3 });
  fromBrowser.end();
  assert.deepEqual((await Promise.all([second, fourth])).map((error) => error.code), ["cdp_transport_closed", "cdp_transport_closed"]);
});

test("serializes writes across writable backpressure", async () => {
  const fromBrowser = new PassThrough();
  const observed: Buffer[] = [];
  const callbacks: Array<() => void> = [];
  const writable = new Writable({
    highWaterMark: 1,
    write(chunk, _encoding, callback) {
      observed.push(Buffer.from(chunk as Buffer));
      callbacks.push(callback);
    },
  });
  const transport = new CdpPipeTransport(fromBrowser, writable);
  const first = transport.send("A.one");
  const second = transport.send("A.two");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(observed.length, 1);
  const drained = once(writable, "drain");
  callbacks.shift()?.();
  await drained;
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(observed.length, 2);
  callbacks.shift()?.();
  transport.close();
  await Promise.all([first.catch(() => {}), second.catch(() => {})]);
});
