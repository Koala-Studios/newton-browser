import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBrowserEngine } from "../../apps/mcp-server/dist/embedding.js";

const filters = `<style>.f input{display:none}.f label{display:block;width:200px;height:24px;cursor:pointer}.b{width:120px;height:30px;cursor:pointer}</style>
  <div class=f><label>Black <span>74</span><input type=checkbox value=black></label><label>Blue <span>55</span><input type=checkbox value=blue></label><label>Black Marl <span>3</span><input type=checkbox value=marl></label></div>
  <div class=b onclick="document.title='opened'">More sizes</div><p id=o></p>
  <script>addEventListener('change',()=>{o.textContent='chosen '+[...document.querySelectorAll('input:checked')].map(i=>i.value)})</script>`;

test("a filter whose checkbox is hidden under its label is listed, found by name and pressed, in an embedded app too", { timeout: 60_000 }, async t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nbu-")));
  const server = http.createServer((request, response) => { response.setHeader("content-type", "text/html"); response.end(request.url === "/app" ? `<title>Shop</title><iframe src="http://localhost:${server.address().port}/" width=600 height=400></iframe>` : `<title>Shop</title>${filters}`); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const engine = createBrowserEngine({ configDirectory: root });
  t.after(async () => { await engine.close?.(); server.closeAllConnections(); server.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  const read = result => JSON.parse(result.content.find(part => part.type === "text").text);
  for (const address of ["/", "/app"]) {
    const { sessionId } = read(await engine.start({ url: `http://127.0.0.1:${server.address().port}${address}` }, {})); let commandId = 1;
    const act = async action => read(await engine.call("browser.act", { sessionId, command: { commandId: commandId++, action } }));
    const nodes = async () => read(await engine.call("browser.observe", { sessionId })).observation.nodes;
    const target = (role, name) => ({ kind: "semantic", role, name, exact: false });
    const waited = await act({ kind: "wait_for", target: target("control", "Black") }); assert.equal(waited.reason, "completed", `${address} ${JSON.stringify(waited)}`);
    const listed = (await nodes()).filter(node => node.role === "checkbox").map(node => [node.name, node.checked]);
    assert.deepEqual(listed, [["Black 74", false], ["Blue 55", false], ["Black Marl 3", false]], address);
    assert.equal((await act({ kind: "click", target: target("control", "Blue") })).reason, "completed", address);
    assert.equal((await act({ kind: "click", target: target("checkbox", "Black Marl") })).reason, "completed", address);
    assert.deepEqual((await nodes()).filter(node => node.checked).map(node => node.name), ["Blue 55", "Black Marl 3"], address);
    const several = await act({ kind: "click", target: target("control", "Bl") });
    assert.equal(several.errorCode, "ambiguous", address);
    assert.equal((await act({ kind: "check", target: target("control", "Black") })).reason, "completed", address);
    assert.deepEqual((await nodes()).filter(node => node.checked).map(node => node.name), ["Black 74", "Blue 55", "Black Marl 3"], address);
    assert.equal((await act({ kind: "click", target: target("control", "More sizes") })).reason, "completed", address);
    await engine.call("browser.session.stop", { sessionId });
  }
});
