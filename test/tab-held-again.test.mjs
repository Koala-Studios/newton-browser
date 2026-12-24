import test from "node:test";
import assert from "node:assert/strict";
import { TabClaims } from "../apps/tab-adapter/src/claims.ts";

// Chrome lets go of a tab as another extension puts a frame in it, which a password manager's menu does as a text field
// gets the focus. The add-on takes the frame out and holds the tab again, and the session goes on as if nothing happened.
const LOST = "Detached while handling command.", REFUSED = "Debugger is not attached to the tab with id: 7.";
function browser() {
  const state = { sent: [], attached: 0, out: 0, frames: ["main"], fail: undefined, refuse: false, gone: [] };
  const api = {
    async attach() { if (state.refuse) throw new Error("No tab with given id 7."); state.attached++; }, async detach() {},
    async sendCommand(_target, method, params) {
      const { fail } = state;
      if (fail?.method === method) { state.fail = undefined; setTimeout(() => { fail.back = authority.holdAgain(7, id => state.gone.push(id)); }); throw new Error(fail.message); }
      state.sent.push([method, params]);
      if (method === "DOM.resolveNode") return { object: { objectId: `node ${params.backendNodeId} of hold ${state.attached}` } };
      if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main" }, childFrames: state.frames.slice(1).map(id => ({ frame: { id } })) } };
      return { from: method };
    },
  };
  const authority = new TabClaims(api, "epoch", { frames: { async out() { state.out++; }, async done() {} } });
  return { authority, state };
}
async function held() {
  const { authority, state } = browser(), owner = authority.bindPort(), token = await authority.claim(owner, 7);
  const send = (method, params = {}) => authority.command(owner, token, method, params);
  await send("Page.enable"); await send("Target.setAutoAttach", { autoAttach: true });
  state.sent.length = 0;
  return { authority, state, send };
}

test("a focus cut off as the tab is lost counts as given, and what the session had turned on is on again", async () => {
  const { state, send } = await held();
  state.fail = { method: "DOM.focus", message: LOST };
  await send("DOM.focus", { backendNodeId: 3 });
  assert.deepEqual([state.attached, state.out], [2, 1]);
  assert.deepEqual(state.sent.map(([method]) => method).sort(), ["Emulation.setFocusEmulationEnabled", "Page.enable", "Target.setAutoAttach"], "and the focus is not given twice");
  assert.deepEqual(await send("Input.insertText", { text: "a" }), { from: "Input.insertText" });
});

test("a read cut off is read again, an input Chrome refused is sent, and a navigation cut off is not repeated", async () => {
  const { state, send } = await held(), count = name => state.sent.filter(([method]) => method === name).length;
  state.fail = { method: "Accessibility.getFullAXTree", message: LOST };
  assert.deepEqual(await send("Accessibility.getFullAXTree"), { from: "Accessibility.getFullAXTree" });
  state.fail = { method: "Input.dispatchMouseEvent", message: REFUSED };
  assert.deepEqual(await send("Input.dispatchMouseEvent", { type: "mouseMoved" }), { from: "Input.dispatchMouseEvent" });
  assert.equal(count("Input.dispatchMouseEvent"), 1);
  state.fail = { method: "Page.navigate", message: LOST };
  await assert.rejects(send("Page.navigate", { url: "https://example.com/" }));
  assert.equal(count("Page.navigate"), 0);
});

test("a reference to a page element from before the loss still stands for that element", async () => {
  const { state, send } = await held(), { object } = await send("DOM.resolveNode", { backendNodeId: 3 });
  state.fail = { method: "DOM.focus", message: LOST };
  await send("DOM.focus", { backendNodeId: 3 });
  await send("Runtime.callFunctionOn", { objectId: object.objectId, arguments: [{ value: 1 }, { objectId: object.objectId }] });
  assert.deepEqual(state.sent.at(-1)[1], { objectId: "node 3 of hold 2", arguments: [{ value: 1 }, { objectId: "node 3 of hold 2" }] });
});

test("the session hears that the frame taken out has gone, and only that one", async () => {
  const { authority, state, send } = await held();
  state.frames = ["main", "stays"];
  for (const frameId of ["stays", "menu", "own process"]) authority.event(7, "Page.frameAttached", { frameId });
  authority.event(7, "Page.frameDetached", { frameId: "own process", reason: "swap" });
  authority.event(7, "Target.attachedToTarget", { sessionId: "s1", targetInfo: { targetId: "own process" } });
  state.fail = { method: "DOM.focus", message: LOST };
  await send("DOM.focus");
  assert.deepEqual(state.gone, ["menu"]);
});

test("a form of many fields goes on losing and holding the tab; a frame that comes straight back ends it", async () => {
  const { authority, state, send } = await held();
  for (let field = 0; field < 30; field++) {
    state.fail = { method: "DOM.focus", message: LOST };
    await send("DOM.focus"); await send("Input.insertText", { text: "a" });
  }
  let tries = 0;
  while (await authority.holdAgain(7, () => undefined)) assert.ok(++tries < 30, "it gives up");
});

test("a tab that closed, one a person took, and an add-on without the means are not held again", async () => {
  const { authority, state } = await held();
  state.refuse = true;
  assert.equal(await authority.holdAgain(7, () => undefined), false);
  authority.detached(7);
  assert.equal(authority.holdAgain(7, () => undefined), undefined);
  const plain = new TabClaims({ async attach() {}, async detach() {}, async sendCommand() { return {}; } }, "epoch");
  await plain.claim(plain.bindPort(), 7);
  assert.equal(plain.holdAgain(7, () => undefined), undefined);
});
