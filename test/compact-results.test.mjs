import assert from "node:assert/strict";
import test from "node:test";

import { compactResult } from "../packages/core/src/receipt-encoding.ts";
import { handleEngineMcp } from "../apps/mcp-server/src/engine-mcp.ts";

// Half of every action's answer was page stamps, the picture's description and steps that only said they ran.
const stamp = { pageId: "p1", frameId: "F".repeat(32), documentGeneration: 7 };
const ran = index => ({ index, dispatch: "acknowledged", postcondition: { state: "not_requested" } });
const waited = index => ({ index, dispatch: "not_started", postcondition: { state: "met", kind: "condition", condition: "ms" } });
const provenance = { pageId: "p1", documentGeneration: 7, captureId: "c4", viewport: { width: 1280, height: 900 }, clip: { x: 0, y: 0, width: 1280, height: 900 }, maskDisposition: "mask_not_applicable" };
const receipt = { sessionId: "s1", commandId: 3, state: "finished", reason: "completed", dispatch: "acknowledged", postcondition: { state: "not_requested" }, nextCommandId: 4, page: stamp,
  steps: [ran(0), waited(1), { ...ran(2), hit: { role: "button", name: "Save" } }],
  observation: { state: "available", trust: "untrusted_page_content", scope: "page", nodes: [], imageData: "iVBORw0KGgo=", mimeType: "image/png", provenance, page: stamp, title: "Shop", url: "https://example.test/" } };

test("a completed receipt keeps what a reader acts on and drops the rest", () => {
  const { observation, ...rest } = compactResult(receipt);
  assert.deepEqual(rest, { sessionId: "s1", commandId: 3, reason: "completed", dispatch: "acknowledged", postcondition: { state: "not_requested" }, nextCommandId: 4, page: { pageId: "p1" },
    steps: [{ index: 2, hit: { role: "button", name: "Save" } }] });
  assert.equal(observation.trust, "untrusted_page_content");
  assert.deepEqual([observation.title, observation.url, observation.provenance], ["Shop", "https://example.test/", { captureId: "c4", viewport: { width: 1280, height: 900 } }]);
  assert.equal(compactResult({ ...receipt, steps: [ran(0), waited(1)] }).steps, undefined);
});

test("nothing uncertain, failed or masked is left out", () => {
  const unsure = { index: 1, dispatch: "attempted", postcondition: { state: "unknown", kind: "files" } };
  assert.deepEqual(compactResult({ ...receipt, steps: [ran(0), unsure] }).steps, [unsure]);
  for (const outcome of [{ reason: "failed", errorCode: "not_found", stoppedAt: 1 }, { reason: "completed", stoppedAt: 1 }, { reason: "timed_out", errorCode: "timed_out" }])
    assert.deepEqual(compactResult({ ...receipt, ...outcome }).steps, receipt.steps);
  const view = changes => compactResult({ ...receipt, observation: { ...receipt.observation, ...changes } }).observation;
  assert.equal(view({ provenance: { ...provenance, maskDisposition: "mask_applied" } }).provenance.maskDisposition, "mask_applied");
  assert.deepEqual(view({ provenance: { ...provenance, clip: { ...provenance.clip, y: 400 } } }).provenance.clip, { x: 0, y: 400, width: 1280, height: 900 });
  assert.deepEqual(view({ page: { ...stamp, pageId: "p2" } }).page, { pageId: "p2" }, "a picture of another page says which");
  assert.deepEqual(view({ newPages: [{ ...stamp, pageId: "p2", selected: false }] }).newPages, [{ pageId: "p2", selected: false }]);
  // An empty list of controls is an answer of its own; under a picture it is not.
  assert.deepEqual(compactResult({ observation: { state: "available", nodes: [] } }).observation.nodes, []);
  const refused = { state: "unavailable", errorCode: "output_budget", detail: "why" };
  assert.deepEqual(compactResult({ observation: refused }), { observation: refused });
  // Still running: the state is the answer.
  assert.deepEqual(compactResult({ commandId: 3, state: "running", dispatch: "attempted" }), { commandId: 3, state: "running", dispatch: "attempted" });
});

test("a host that checks receipts itself gets them whole", async () => {
  const host = { session: () => ({ nextCommandId: 4, submit: async () => receipt, command: () => receipt }) };
  const call = async options => (await handleEngineMcp(host, { id: 1, method: "tools/call", params: { name: "browser.act", arguments: { sessionId: "s1", command: { commandId: 3, action: { kind: "reload" } } } } }, { signal: new AbortController().signal }, options)).result.content;
  const { imageData: _image, ...seen } = receipt.observation;
  assert.deepEqual(JSON.parse((await call({})).at(-1).text), { ...receipt, observation: seen });
  const [picture, text] = await call({ compact: true });
  assert.deepEqual(picture, { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" });
  assert.ok(text.text.length < JSON.stringify({ ...receipt, observation: seen }).length / 2, text.text);
});
