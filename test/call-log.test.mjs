import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { temporaryRoot } from "../scripts/prototypes/support.mjs";
import { callRecord, callLogDirectory, openCallLog } from "../apps/mcp-server/src/call-log.ts";
import { createMcpConnectionHandler } from "../apps/mcp-server/src/mcp-server.ts";
import { createDefaultEngineHost } from "../apps/mcp-server/src/browser-runtime/default-engine-host.ts";
import { EngineHost } from "../apps/mcp-server/src/browser-runtime/engine-host.ts";

const context = { signal: new AbortController().signal };

test("the call log is off until its folder exists, and a stock host then writes to it", async t => {
  const temp = temporaryRoot("call-log"); t.after(() => temp.remove());
  const env = { ...process.env, NEWTON_BROWSER_CONFIG_DIR: temp.root, NEWTON_BROWSER_BROWSER: "chrome" };
  const off = createDefaultEngineHost(env);
  assert.equal(off.onCall, undefined); await off.close();
  assert.equal(fs.existsSync(path.join(temp.root, "calls")), false, "nothing makes it by itself");
  fs.mkdirSync(path.join(temp.root, "calls"));
  assert.equal(callLogDirectory(env, temp.root), path.join(temp.root, "calls"));
  const on = createDefaultEngineHost(env);
  assert.equal(typeof on.onCall, "function"); await on.close();
});

test("a line holds a call's facts and nothing from the page or the caller's words", async t => {
  const records = [];
  const page = { pageId: "p", frameId: "p", documentGeneration: 1 };
  const host = new EngineHost(async () => ({ rootTargetId: "tab_1", epoch: "e", claimGeneration: 1, signal: new AbortController().signal, close: async () => {}, wire: { onEvent: () => () => {}, async send(method, params) {
    if (method === "Target.attachToTarget") return { sessionId: "tab_1" };
    if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "frame", loaderId: "l", url: "https://private.example/secret-path" } } };
    if (method === "Accessibility.getFullAXTree") return { nodes: [] };
    return {};
  } } }));
  t.after(() => host.close());
  host.onCall = record => { records.push(record); };
  const handle = createMcpConnectionHandler(host);
  await handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "claude-code", version: "1" } } }, context);
  const call = (name, args) => handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } }, context);
  const started = JSON.parse((await call("browser.session.start", { url: "https://private.example/secret-path" })).result.content.at(-1).text);
  assert.ok(started.sessionId, JSON.stringify(started));
  await call("browser.act", { sessionId: started.sessionId, command: { commandId: 1, timeoutMs: 1000, observe: "none", action: { kind: "sequence", steps: [{ kind: "fill", target: { kind: "selector", selector: "#secret-field" }, value: "hunter2" }, { kind: "wait_for", text: "secret words", timeoutMs: 700 }] } } });
  await call("browser.act", { sessionId: started.sessionId, command: { commandId: 9, action: { kind: "reload" } } });
  assert.deepEqual(records.map(record => [record.tool, record.client]), [["browser.session.start", "claude-code"], ["browser.act", "claude-code"], ["browser.act", "claude-code"]]);
  assert.deepEqual(records[1].kinds, ["fill", "wait_for"]);
  assert.deepEqual([records[1].observe, records[1].waitMs, typeof records[1].ms, records[1].outcome !== "ok"], ["none", 700, "number", true]);
  assert.deepEqual([records[2].outcome, records[2].error], ["refused", "command_sequence_gap"]);
  assert.ok(new Set(records.map(record => record.session)).size === 1 && !JSON.stringify(records).includes(started.sessionId));
  assert.doesNotMatch(JSON.stringify(records), /secret|private|hunter2|example/u);
  void page;
});

test("lines go to the day's file, readable by the owner only, and old days are dropped", async t => {
  const temp = temporaryRoot("call-log-files"); t.after(() => temp.remove());
  fs.writeFileSync(path.join(temp.root, "2026-01-01.jsonl"), "{}\n"); fs.writeFileSync(path.join(temp.root, "notes.txt"), "kept");
  const write = openCallLog(temp.root), at = new Date().toISOString();
  for (const tool of ["a", "b"]) write({ at, version: "1", tool, ms: 1, outcome: "ok", bytes: 0 });
  const file = path.join(temp.root, `${at.slice(0, 10)}.jsonl`);
  const end = performance.now() + 3000;
  while (performance.now() < end && !(fs.existsSync(file) && fs.readFileSync(file, "utf8").split("\n").length === 3)) await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(fs.readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line).tool).sort(), ["a", "b"]);
  if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(temp.root).filter(name => !name.startsWith(".")).sort(), [path.basename(file), "notes.txt"]);
  openCallLog(path.join(temp.root, "missing"))({ at, version: "1", tool: "c", ms: 1, outcome: "ok", bytes: 0 });
});

test("a line tells pauses asked for apart from time really waited", () => {
  const steps = [{ kind: "click", target: { kind: "ref", ref: "e1" }, waitFor: { text: "Saved", timeoutMs: 4_000 } }, { kind: "wait_for", ms: 3_000 }, { kind: "wait_for", state: "settled", timeoutMs: 500 }, { kind: "wait_for", ms: 2_000 }];
  const told = { reason: "completed", steps: [{ index: 0, waitedMs: 1_200 }, { index: 1, endedEarly: "Waited 2 of 3 s" }, { index: 3, waitedMs: 1_100 }] };
  const record = callRecord({ tool: "browser.act", args: { sessionId: "s1", command: { commandId: 1, action: { kind: "sequence", steps } } }, response: { result: { content: [{ type: "text", text: JSON.stringify(told) }] } }, ms: 9 });
  assert.deepEqual([record.pauses, record.pauseMs, record.waitedMs, record.endedEarly], [2, 5_000, 2_300, 1]);
});
