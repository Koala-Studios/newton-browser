import net from "node:net";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { NativeChannel } from "./native-wire.ts";
import { nativeSocketEndpoint } from "./native-endpoint.ts";

type Peer={channel:NativeChannel;inFlight:Set<number>;usedAt?:number;retire():void};
const CONNECTION_LIMIT=16;

/** Chrome-launched, port-owned private IPC. It is never installed as a daemon.
 * The table holds 16 connections (the adapter binds as many). When it is full, the connection idle longest (at least
 * idleEvictMs since its last request or response, none pending) makes room, so sessions nobody stopped cannot lock
 * every later caller out of the browser. With no such connection a caller is told the browser is at capacity. */
export async function startNativeBroker(directory: string, input: Readable, output: Writable, options:{idleEvictMs?:number}={}) {
  const idleEvictMs=options.idleEvictMs??60_000;
  const root = await fs.realpath(directory);
  if ((await fs.lstat(root)).isSymbolicLink()) throw new Error("native_directory_invalid");
  // Installer restricts this directory to the current OS user. The capability is never sent to Chrome or the model.
  const token = randomBytes(32).toString("hex"); const epoch = randomUUID();
  const endpoint = await nativeSocketEndpoint(epoch);
  const connections = new Map<string, Peer>();
  let disposed = false;
  let advertised=false;
  const advertisement = path.join(root, `connection-${epoch}.json`);
  const stagedAdvertisement=advertisement+'.stage';
  let hello: Record<string, unknown> | undefined;
  let acceptHello!:()=>void,rejectHello!:(error:Error)=>void;
  const ready=new Promise<void>((resolve,reject)=>{acceptHello=resolve;rejectHello=reject;});
  void ready.catch(()=>{});
  let rejectClosed!:(error:Error)=>void;
  const closed=new Promise<never>((_resolve,reject)=>{rejectClosed=reject;});void closed.catch(()=>{});
  const startupTimer=setTimeout(()=>{void close(new Error('native_handshake_timeout'));},5000);
  let server:net.Server|undefined;
  const native = new NativeChannel(input, output, raw => {
    const message = raw as Record<string, unknown>;
    if (message.type === "hello") {
      if(hello||message.protocolMajor!==1||typeof message.epoch!=='string'||!/^[a-zA-Z0-9_-]{1,120}$/.test(message.epoch)||typeof message.digest!=='string'||!/^[a-f0-9]{64}$/.test(message.digest)){
        void close(new Error('native_protocol_mismatch'));return;
      }
      hello = message;acceptHello();return;
    }
    if (typeof message.connectionId !== "string") return;
    const peer = connections.get(message.connectionId);
    if(peer){
      const payload=message.payload as Record<string,unknown>|undefined;
      if(payload?.type==='response'){
        if(!Number.isSafeInteger(payload.id)||!peer.inFlight.delete(Number(payload.id))){peer.channel.close();return;}
        peer.usedAt=performance.now();
      }
      void peer.channel.send(message.payload).catch(()=>peer.channel.close());
    }
  }, () => { void close(); });
  const evictIdle=()=>{
    const now=performance.now();let oldest:Peer|undefined;
    for(const peer of connections.values())if(peer.usedAt!==undefined&&!peer.inFlight.size&&now-peer.usedAt>=idleEvictMs&&(!oldest||peer.usedAt<oldest.usedAt!))oldest=peer;
    oldest?.retire();return oldest!==undefined;
  };
  server = net.createServer(socket => {
    if (disposed) { socket.destroy(); return; }
    if (connections.size >= CONNECTION_LIMIT && !evictIdle()) {
      // Said, not just dropped: a bare close reads as a browser that is gone.
      const refused=new NativeChannel(socket,socket,()=>{},()=>{});const timer=setTimeout(()=>socket.destroy(),3000);
      void refused.send({type:'refused',error:'native_connection_capacity'}).then(()=>socket.end(),()=>socket.destroy());
      socket.on('close',()=>clearTimeout(timer));return;
    }
    const connectionId = randomUUID(); let authenticated = false; let opened = false;const inFlight=new Set<number>();
    const releaseOwner=()=>{
      clearTimeout(timer);connections.delete(connectionId);
      if(opened){opened=false;void native.send({type:'close',connectionId}).catch(()=>{});}
    };
    const timer = setTimeout(() => socket.destroy(), 3000);
    const client = new NativeChannel(socket, socket, raw => {
      const message = raw as Record<string, unknown>;
      if (!authenticated) {
        if (message.type !== "connect" || message.protocolMajor !== 1 || typeof message.token !== "string"
          || message.token.length !== token.length || !timingSafeEqual(Buffer.from(message.token), Buffer.from(token))) { client.close(); return; }
        authenticated = true; clearTimeout(timer);peer.usedAt=performance.now();
        if (!hello || hello.protocolMajor !== 1) { client.close(); return; }
        opened = true;
        void native.send({ type: "open", connectionId }).then(() => client.send({ type: "connected", ...hello, brokerEpoch: epoch })).catch(() => client.close());
        return;
      }
      // Caller cannot select another owner, native destination or authority operation.
      if (message.type !== "request" || !Number.isSafeInteger(message.id) || Number(message.id) <= 0 || inFlight.size >= 64||inFlight.has(Number(message.id))) { client.close(); return; }
      inFlight.add(Number(message.id));peer.usedAt=performance.now();
      void native.send({ type: "request", connectionId, request: message }).catch(() => client.close());
    }, releaseOwner);
    const peer:Peer={channel:client,inFlight,retire:()=>{releaseOwner();void client.send({type:'retired'}).catch(()=>{}).finally(()=>client.close());}};
    connections.set(connectionId, peer);
    socket.on("close",releaseOwner);
  });
  try{
    await Promise.race([new Promise<void>((resolve, reject) => { server!.once("error", reject); server!.listen(endpoint, resolve); }),closed]);
    await ready;
    if(disposed)throw new Error('connection_lost');
    await fs.writeFile(stagedAdvertisement, JSON.stringify({ version: 1, endpoint, token, epoch, pid: process.pid }), { flag: "wx", mode: 0o600 });
    if(disposed){await fs.unlink(stagedAdvertisement).catch(()=>{});throw new Error('connection_lost');}
    await fs.rename(stagedAdvertisement,advertisement);
    advertised=true;
    if(disposed){await fs.unlink(advertisement).catch(()=>{});throw new Error('connection_lost');}
    await native.send({ type: "broker_ready" });
  }catch(error){await close();await fs.unlink(stagedAdvertisement).catch(()=>{});throw error;}finally{clearTimeout(startupTimer);}
  async function close(reason=new Error('connection_lost')): Promise<void> {
    if (disposed) {server?.close();return;} disposed = true;
    clearTimeout(startupTimer);rejectHello(reason);rejectClosed(reason);
    connections.forEach(peer => peer.channel.close()); connections.clear(); native.close(); server?.close();
    if(advertised)await fs.unlink(advertisement).catch(() => undefined);
  }
  return { advertisement, close };
}
