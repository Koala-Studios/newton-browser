import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBrowserEngine } from "../../apps/mcp-server/dist/embedding.js";

const shop = `<title>Reviews</title>
  <div role=dialog aria-label="Main navigation" style="position:fixed;left:-400px;top:0;width:300px;height:600px"><a href=/x>Home</a></div>
  <div style="position:relative;width:120px;height:32px"><button style="width:120px;height:32px">Sort</button>
  <select aria-hidden=false style="position:absolute;inset:0;width:120px;height:32px;opacity:0" onchange="document.title=this.value"><option>Most relevant<option>Newest first<option>Oldest first</select></div>
  <label>Profiles <select id=p><option>1,000 profiles, up to 10,000 sends<option>10,000 profiles, up to 100,000 sends<option>10,500 profiles, up to 105,000 sends</select></label>
  <form action=/found><input name=q aria-label="Search apps"></form>
  <input aria-label="Quick search" onkeydown="if(event.key==='Enter')location.href='/found?q='+this.value">`;

test("a refusal names what is really in the way, an option goes by its words, and Enter may leave the page", { timeout: 60_000 }, async t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nbr-")));
  const server = http.createServer((request, response) => { response.setHeader("content-type", "text/html"); response.end(request.url.startsWith("/found") ? "<title>Found</title><h1>Results</h1>" : shop); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const engine = createBrowserEngine({ configDirectory: root }), url = `http://127.0.0.1:${server.address().port}/`;
  t.after(async () => { await engine.close?.(); server.closeAllConnections(); server.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  const read = result => JSON.parse(result.content.find(part => part.type === "text").text);
  const { sessionId } = read(await engine.start({ url }, {})); let commandId = 1;
  const act = async action => read(await engine.call("browser.act", { sessionId, command: { commandId: commandId++, action } }));
  const target = (role, name) => ({ kind: "semantic", role, name, exact: false }), profiles = { kind: "selector", selector: "#p" };
  const covered = await act({ kind: "click", target: target("button", "Sort") });
  assert.equal(covered.errorCode, "target_covered"); assert.match(covered.detail, /select "Most relevant"/u); assert.doesNotMatch(covered.detail, /Main navigation/u);
  // The list by the option it shows, and an option by a part of its words.
  assert.equal((await act({ kind: "select", target: target("option", "Most relevant"), value: "Newest" })).reason, "completed");
  assert.equal((await act({ kind: "wait_for", title: "Newest first" })).reason, "completed");
  const chosen = await act({ kind: "select", target: profiles, value: "10,000" });
  assert.equal(chosen.reason, "completed", JSON.stringify(chosen)); assert.match(JSON.stringify(chosen), /10,000 profiles, up to 100,000 sends/u);
  const several = await act({ kind: "select", target: profiles, value: "profiles" });
  assert.equal(several.errorCode, "ambiguous"); assert.match(several.detail, /10,500 profiles/u);
  const none = await act({ kind: "select", target: profiles, value: "77" });
  assert.equal(none.errorCode, "not_found"); assert.match(none.detail, /1,000 profiles/u);
  for (const name of ["Search apps", "Quick search"]) {
    const sent = await act({ kind: "sequence", steps: [{ kind: "fill", target: target("control", name), value: "loyalty" }, { kind: "press", target: target("control", name), keys: ["Enter"] }, { kind: "wait_for", text: "Results" }] });
    assert.equal(sent.reason, "completed", `${name} ${JSON.stringify(sent)}`);
    assert.equal((await act({ kind: "navigate", url })).reason, "completed");
  }
});
