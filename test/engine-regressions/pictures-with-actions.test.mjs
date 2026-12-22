import test from "node:test";
import assert from "node:assert/strict";
import { SessionEngine } from "../../packages/driver/src/session-engine.ts";

// Dec 2026: 56% of actions were followed by a screenshot call, 85% of scrolls; after a click it is even odds, so only
// a scroll brings a picture unasked, and only to a caller that looks at pictures.
const page = { pageId: "p", frameId: "p", documentGeneration: 1 };
function session() {
  const engine = new SessionEngine("s1", { bindPage: () => page, act: async () => ({ state: "not_requested" }),
    observe: async () => ({ state: "available", nodes: [], page }), screenshot: async () => ({ state: "available", kind: "picture", nodes: [], page }),
    screenshotAfterAction: async () => ({ state: "available", kind: "picture", nodes: [], page }), close: async () => {} });
  let id = 0;
  return { engine, act: async (action, extra = {}) => (await engine.submit({ commandId: ++id, action, ...extra })).observation.kind };
}
const scroll = { kind: "scroll", x: 0, y: 300 }, click = { kind: "click", target: { kind: "selector", selector: "#a" } };

test("a scroll brings a picture to a caller that looks at pictures, and to no other", async () => {
  const { engine, act } = session();
  assert.equal(await act(scroll), undefined);
  await engine.screenshot({});
  assert.equal(await act(scroll), "picture");
  assert.equal(await act({ kind: "sequence", steps: [click, scroll] }), "picture");
  assert.equal(await act(click), undefined, "a click brings none unless asked");
  assert.equal(await act(scroll, { observe: "local" }), undefined, "what the caller asked for wins");
  assert.equal(await act(scroll), "picture");
  await engine.observe({});
  assert.equal(await act(scroll), undefined, "reading text again, it gets text");
  await engine.stop();
});

test("a picture taken right after an action says once that it could have come with it", async () => {
  const { engine, act } = session();
  assert.equal(engine.pictureHint(), undefined);
  await act(click, { observe: "screenshot" });
  assert.equal(engine.pictureHint(), undefined);
  await act(click); await engine.observe({});
  assert.equal(engine.pictureHint(), undefined, "something was read in between");
  await act(click);
  assert.match(engine.pictureHint(), /observe: "screenshot"/u);
  await act(click);
  assert.equal(engine.pictureHint(), undefined);
  await engine.stop();
});
