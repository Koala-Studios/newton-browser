import path from "node:path";
import type { Readable, Writable } from "node:stream";

import {
  MODERN_MCP_PROTOCOL_VERSION,
  serveModernMcpStdio,
  type JsonRpcId,
  type ModernMcpRequest,
  type ModernMcpRequestContext,
  type ModernMcpResponse,
} from "./modern-mcp-stdio.ts";
import { EngineHost } from "./browser-runtime/engine-host.ts";
import { ENGINE_INSTRUCTIONS, handleEngineMcp } from "./engine-mcp.ts";
import { NEWTON_BROWSER_VERSION } from "./package-metadata.ts";
import { createDefaultEngineHost, installedBrowser } from "./browser-runtime/default-engine-host.ts";
import { preparePrivateBrowserLater } from "./browser-runtime/private-app.ts";
import { configDirectory } from "./config.ts";
import { importEntry, installedSince } from "./installed-version.ts";

/** What one version of the server does for a client's connection. A later version takes a connection over through
 * `openBrowserConnection`, so its name, input and this shape stay as they are across versions. */
export type BrowserConnection = Readonly<{
  handle(request: ModernMcpRequest, context: ModernMcpRequestContext): Promise<ModernMcpResponse | null>;
  /** A browser or tab is open for the client. */
  busy(): boolean;
  /** What the next version has to know of the client. */
  client(): { classic: boolean; clientName?: string };
  close(): Promise<void>;
}>;

export function openBrowserConnection(input: { host?: EngineHost; classic?: boolean; clientName?: string } = {}): BrowserConnection {
  const host = input.host ?? createDefaultEngineHost();
  if (!input.host) preparePrivateBrowserLater(installedBrowser, configDirectory());
  host.watchDirectory ??= path.join(configDirectory(), "watches");
  host.idleMs ??= EngineHost.SESSION_IDLE_MS;
  if (input.clientName !== undefined) host.clientName = input.clientName;
  const state = { classic: input.classic === true };
  return {
    handle: createMcpConnectionHandler(host, state),
    busy: () => host.busy,
    client: () => ({ classic: state.classic, ...(host.clientName === undefined ? {} : { clientName: host.clientName }) }),
    async close() {
      try { await host.stopAll(); } catch { /* close is the authoritative retry/terminal cleanup path */ }
      await host.close();
    },
  };
}

export async function startNewtonBrowserMcpServer(input: { host?: EngineHost; readable?: Readable; writable?: Writable } = {}): Promise<void> {
  let current = openBrowserConnection(input);
  let since = Date.now() - process.uptime() * 1000, running = 0, moving: Promise<void> | undefined;
  /** A version installed since this one started takes the connection as the client starts a session with nothing open. */
  const move = async (): Promise<void> => {
    const next = installedSince(since);
    if (!next) return;
    since = Date.parse(next.at);
    if (next.version === NEWTON_BROWSER_VERSION) return;
    try {
      const { openBrowserConnection: open } = await importEntry(next) as { openBrowserConnection?: typeof openBrowserConnection };
      if (typeof open !== "function") return;
      const opened = open(current.client()), old = current;
      current = opened;
      await old.close().catch(() => undefined);
    } catch (error) { process.stderr.write(`newton_browser_version_unusable: ${next.version}: ${error instanceof Error ? error.message : String(error)}\n`); }
  };
  try {
    await serveModernMcpStdio({
      readable: input.readable ?? process.stdin,
      writable: input.writable ?? process.stdout,
      async handleRequest(request, context) {
        await moving;
        if (startsSession(request) && !running && !current.busy()) await (moving = move().finally(() => { moving = undefined; }));
        running++;
        try { return await current.handle(request, context); } finally { running--; }
      },
    });
  } finally { await current.close(); }
}
function startsSession(request: ModernMcpRequest): boolean {
  const name = request.method === "tools/call" && isObject(request.params) ? request.params.name : undefined;
  return typeof name === "string" && /session[._]start$/u.test(name);
}

/** Classic MCP protocol versions answered after an `initialize` handshake, newest first. */
export const CLASSIC_MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;

/**
 * One connection's request handler. A client that opens with the classic `initialize` handshake
 * (Claude Code does, depending on its release and settings) gets the same tools as a 2026-07-28
 * client, without the per-request protocol metadata; the tool calls themselves are identical.
 */
export function createMcpConnectionHandler(host: EngineHost, state: { classic: boolean } = { classic: false }) {
  return async (request: ModernMcpRequest, context: ModernMcpRequestContext): Promise<ModernMcpResponse | null> => {
    if (request.method === "initialize" && !state.classic) {
      const requested = isObject(request.params) ? request.params.protocolVersion : undefined;
      const protocolVersion = CLASSIC_MCP_PROTOCOL_VERSIONS.find(version => version === requested) ?? CLASSIC_MCP_PROTOCOL_VERSIONS[0];
      state.classic = true;
      const client = isObject(request.params) && isObject(request.params.clientInfo) ? request.params.clientInfo.name : undefined;
      if (typeof client === "string") host.clientName = client;
      return { jsonrpc: "2.0", id: request.id, result: { protocolVersion, capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "newton-browser", version: NEWTON_BROWSER_VERSION }, instructions: ENGINE_INSTRUCTIONS } };
    }
    if (!state.classic) return handleMcpMessage(host, request, context);
    if (request.method === "ping") return { jsonrpc: "2.0", id: request.id, result: {} };
    if (request.method !== "tools/list" && request.method !== "tools/call") return errorResponse(request.id, -32601, "Unsupported MCP method.");
    // The classic list may carry a pagination cursor; the catalog is one page.
    const { cursor: _cursor, _meta: _classicMeta, ...params } = isObject(request.params) ? request.params : {};
    return handleEngineMcp(host, { ...request, params: { _meta: {}, ...params } }, context, { rerouteTools: true, compact: true });
  };
}

export async function handleMcpMessage(
  host: EngineHost,
  message: ModernMcpRequest,
  context: ModernMcpRequestContext = { signal: new AbortController().signal },
): Promise<ModernMcpResponse | null> {
  const metadataError = validateRequestMetadata(message.params);
  const client = isObject(message.params?._meta) ? message.params._meta["io.modelcontextprotocol/clientInfo"] : undefined;
  if (isObject(client) && typeof client.name === "string") host.clientName = client.name;
  if (metadataError) return errorResponse(message.id, metadataError.code, metadataError.message, metadataError.data);
  return handleEngineMcp(host, message, context, { rerouteTools: true, compact: true });
}

function validateRequestMetadata(params: Record<string, unknown> | undefined):
  | { code: number; message: string; data: Record<string, unknown> }
  | null {
  const metadata = isObject(params?._meta) ? params._meta : {};
  const requested = metadata["io.modelcontextprotocol/protocolVersion"];
  if (typeof requested !== "string" || requested.length === 0 || requested.length > 80) {
    return {
      code: -32602,
      message: "Missing MCP protocol version metadata.",
      data: { errorCode: "protocol_version_required" },
    };
  }
  if (requested !== MODERN_MCP_PROTOCOL_VERSION) {
    return {
      code: -32022,
      message: "Unsupported MCP protocol version.",
      data: {
        supported: [MODERN_MCP_PROTOCOL_VERSION],
        requested,
      },
    };
  }
  if (!isObject(metadata["io.modelcontextprotocol/clientCapabilities"])) {
    return {
      code: -32602,
      message: "Missing MCP client capabilities metadata.",
      data: { errorCode: "client_capabilities_required" },
    };
  }
  const clientInfo = metadata["io.modelcontextprotocol/clientInfo"];
  if (clientInfo !== undefined && (!isObject(clientInfo)
    || typeof clientInfo.name !== "string" || clientInfo.name.length === 0 || clientInfo.name.length > 240
    || typeof clientInfo.version !== "string" || clientInfo.version.length === 0 || clientInfo.version.length > 120)) {
    return {
      code: -32602,
      message: "Invalid MCP client info metadata.",
      data: { errorCode: "invalid_client_info" },
    };
  }
  return null;
}

function errorResponse(id: JsonRpcId, code: number, message: string, data?: unknown): ModernMcpResponse {
  return { jsonrpc: "2.0", id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
