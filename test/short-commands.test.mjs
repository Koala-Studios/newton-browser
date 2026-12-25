import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { controlLine, isShortCommand, parse, shortTarget } from "../apps/mcp-server/src/short-commands.ts";
import { whenUnused } from "../apps/mcp-server/src/socket-bridge.ts";
import { discoverBrowserExecutable } from "../apps/mcp-server/src/browser-runtime/browser-discovery.ts";

const entry = path.join(path.dirname(fileURLToPath(import.meta.url)), "../apps/mcp-server/dist/index.js");

test("a target reads as a person or another tool writes it", () => {
  const control = (name, exact = false) => ({ kind: "semantic", role: "control", name, exact });
  for (const [written, meant] of [["e12", { kind: "ref", ref: "e12" }], ["@e12", { kind: "ref", ref: "e12" }], ["Save product", control("Save product")], ["Save", control("Save")], ["\"Log in\"", control("Log in")],
    ["button \"Save\"", { kind: "semantic", role: "button", name: "Save", exact: false }], ["link=Help", { kind: "semantic", role: "link", name: "Help", exact: false }], ["Tab settings", { kind: "semantic", role: "tab", name: "settings", exact: false }],
    ["#save", { kind: "selector", selector: "#save" }], [".row > button", { kind: "selector", selector: ".row > button" }], ["input[name=q]", { kind: "selector", selector: "input[name=q]" }], ["button", { kind: "selector", selector: "button" }]]) {
    assert.deepEqual(shortTarget(written), meant, written);
  }
  assert.equal(shortTarget("getByRole('button', { name: 'Save' })").role, "button");
});

test("short commands are told from tools, pages to picture and other commands", () => {
  for (const words of [["open", "https://a.example"], ["-s", "one", "click", "Save"], ["click", "e3", "-s=one"], ["screenshot"], ["screenshot", "e4"], ["screenshot", "--full-page"], ["tab-list"], ["go-back"], ["find", "price"]]) assert.equal(isShortCommand(words), true, words.join(" "));
  for (const words of [["shots", "a.html"], ["screenshot", "https://a.example"], ["screenshot", "page.html"], ["screenshot", "{\"sessionId\":\"s1\"}"], ["screenshot", "--session-id", "s1"], ["bridge"], ["call", "act"], ["install", "codex"], []]) assert.equal(isShortCommand(words), false, words.join(" "));
  assert.deepEqual(parse(["fill", "e1", "a", "b", "--submit", "-s", "two", "--out=pics"]), { words: ["fill", "e1", "a", "b"], flags: { submit: true, out: "pics" }, session: "two" });
  assert.equal(controlLine({ ref: "e2", role: "button", name: "Save", disabled: true, context: [{ role: "dialog", name: "Cookies" }] }), "e2 button \"Save\" disabled (dialog \"Cookies\")");
});

test("a bridge nobody uses ends by itself, and one with a session open does not", async () => {
  let open = 1, ended = 0;
  const stop = whenUnused(() => open, 40, () => { ended++; });
  await new Promise(resolve => setTimeout(resolve, 120)); assert.equal(ended, 0);
  open = 0; await new Promise(resolve => setTimeout(resolve, 200)); assert.equal(ended, 1); stop();
});

test("a task runs in a shell with short commands, and sessions of the same name stay apart", { timeout: 60_000, skip: process.platform === "win32" && "the bridge needs a Unix socket" }, async t => {
  if (!discoverBrowserExecutable({ family: "chrome", env: process.env })) { t.skip("Chrome is unavailable"); return; }
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nbs-")));
  const env = { ...process.env, NEWTON_BROWSER_CONFIG_DIR: root }; delete env.NEWTON_BROWSER_SESSION;
  const server = http.createServer((request, response) => {
    response.setHeader("content-type", "text/html");
    response.end(request.url === "/done" ? "<title>Done</title><h1>Order 42</h1>" : `<title>Shop</title><label>Name <input id=n></label><label>Size <select id=s><option>Small<option>Large</select></label><button>Save</button><button>Save as draft</button>
      <script>document.querySelector('button').onclick=()=>setTimeout(()=>{document.body.insertAdjacentHTML('beforeend','<a href="/done">See '+n.value+' '+s.value+'</a>')},900)</script>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const bridge = () => { try { return JSON.parse(fs.readFileSync(path.join(root, "bridge.json"), "utf8")).pid; } catch { return undefined; } };
  t.after(async () => {
    const pid = bridge();
    if (pid) { process.kill(pid, "SIGTERM"); for (let tries = 0; tries < 100 && bridge(); tries++) await new Promise(resolve => setTimeout(resolve, 50)); }
    server.closeAllConnections(); server.close(); fs.rmSync(root, { recursive: true, force: true });
  });
  const run = (...args) => new Promise(resolve => {
    const child = spawn(process.execPath, [entry, ...args], { env, stdio: ["ignore", "pipe", "pipe"] }); let out = "";
    child.stdout.on("data", chunk => { out += chunk; }); child.stderr.on("data", chunk => { out += chunk; }); child.on("close", code => resolve({ out, code }));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.match((await run("click", "Save")).out, /session_not_open/u);
  const opened = await run("open", `${base}/`); assert.equal(opened.code, 0, opened.out); assert.match(opened.out, /e\d+ button "Save as draft"/u);
  for (const words of [["fill", "Name", "Blue", "mug"], ["select", "Size", "Large"], ["click", "Save"], ["click", "See Blue mug"]]) { const done = await run(...words); assert.equal(done.code, 0, done.out); }
  assert.match((await run("text")).out, /Order 42/u);
  await run("goto", `${base}/`); assert.match((await run("find", "/large/i")).out, /option "Large"/u);
  const unsure = await run("click", "button \"Sav\""); assert.match(unsure.out, /ambiguous/u); await run("goto", `${base}/done`);
  const missing = await run("find", "Order 43"); assert.equal(missing.code, 1); assert.match((await run("find", "/order \\d+/i")).out, /Order 42/u);
  const picture = /picture (.+\.png)/u.exec((await run("screenshot", "--out", path.join(root, "pics"))).out)?.[1]; assert.ok(fs.statSync(picture).size > 500);
  const second = await run("open", `${base}/`), id = /session (s\d+)\./u.exec(second.out)?.[1]; assert.ok(id, second.out);
  assert.match((await run("text", "-s", id)).out, /Save as draft/u); assert.match((await run("text")).out, /Order 42/u);
  // A name its worker gave is that worker's: opening again goes on in the same session.
  const first = await run("open", `${base}/`, "-s", "mine", "--screenshot", "--text", "--out", path.join(root, "pics")); assert.equal(first.code, 0, first.out); assert.match(first.out, /picture .+\.png/u); const again = await run("open", `${base}/done`, "-s", "mine");
  assert.match(again.out, /session mine, already open/u); assert.match(again.out, /Order 42/u);
  assert.equal((await run("sessions")).out.trim().split("\n").length, 3); assert.equal((await run("close", "-s", "mine")).code, 0);
  assert.equal((await run("close", "-s", id)).code, 0); assert.equal((await run("close")).code, 0);
  assert.match((await run("sessions")).out, /none open/u);
  assert.match(execFileSync(process.execPath, [entry, "click", "--help"], { env, encoding: "utf8" }), /snapshot \[target\]/u);
});
