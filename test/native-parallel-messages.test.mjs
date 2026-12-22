import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { NativeChannel, nativeFrame } from "../apps/mcp-server/src/native-wire.ts";
import { NativeAssembly, nativePackets } from "../packages/core/src/native-packets.ts";

// Dec 22: reading an admin's settings page asks for 64 things at once; the answers' packets mixed, more than 16 were
// half-arrived, and the receiver closed the link: the session was over on every try, on 0.7.49 too.
const answers = Array.from({ length: 64 }, (_, id) => ({ type: "response", id, result: { text: String(id).padEnd(40_000, "x") } }));

test("many large messages sent at once arrive whole, in order and unmixed", async () => {
  const wire = new PassThrough(), received = []; let lost = false;
  const order = [], look = new NativeChannel(wire, new PassThrough(), message => received.push(message), () => { lost = true; });
  wire.on("data", chunk => { for (const match of chunk.toString("latin1").matchAll(/"id":"([0-9a-f-]{36})"/gu)) order.push(match[1]); });
  const channel = new NativeChannel(new PassThrough(), wire, () => {}, () => {});
  await Promise.all(answers.map(answer => channel.send(answer)));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(lost, false);
  assert.deepEqual(received.map(message => message.id), answers.map(answer => answer.id));
  assert.equal(order.filter((id, index) => id !== order[index - 1]).length, answers.length, "each message's packets are together");
  look.close(); channel.close();
  await assert.rejects(channel.send({}), /native_closed/u);
});

test("a receiver takes as many mixed messages as an older host may have going", () => {
  const assembly = new NativeAssembly(), packets = answers.map((answer, id) => [...nativePackets(`m${id}`, answer)]), arrived = [];
  for (let part = 0; part < packets[0].length; part++) for (const message of packets) { const done = assembly.accept(message[part]); if (done) arrived.push(done.value.id); }
  assert.deepEqual(arrived, answers.map(answer => answer.id));
  assert.ok(nativeFrame({}).length > 4);
});
