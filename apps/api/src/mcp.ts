/**
 * MCP server on the API Worker: stateless Streamable HTTP with JSON responses
 * (no sessions, no event streams, no Durable Objects). One JSON-RPC message
 * per POST.
 *
 * Dual-era (MCP 2026-07-28, "Versioning: Backward Compatibility"):
 *   - modern requests carry `_meta["io.modelcontextprotocol/protocolVersion"]`
 *     plus the MCP-Protocol-Version, Mcp-Method and Mcp-Name headers, and use
 *     server/discover instead of a handshake;
 *   - legacy requests (2025-11-25 and earlier) start with initialize.
 *
 * Tools run the same code as the HTTP routes. scan_store goes through
 * requestScan, so it has exactly GET /scan's cache and per-IP limits: the
 * caller's IP is CF-Connecting-IP of this request.
 */
import {
  LEADERBOARD_CATEGORIES,
  LEADERBOARD_PERIODS,
  LEGACY_PROTOCOL_VERSIONS,
  MCP_SERVER_INFO,
  MCP_TOOLS,
  MODERN_PROTOCOL_VERSIONS,
  SUPPORTED_PROTOCOL_VERSIONS,
  resultPageUrl,
} from "@agent-ready/discovery";
import type { Env } from "./env.js";
import { cacheKeyForUrl } from "./cache-key.js";
import { requestScan } from "./scan-request.js";
import { targetFor } from "./scan.js";
import { latestScanForDomain, leaderboardEntries, readScanCache, type StoredScan } from "./storage.js";
import { parseStoreHost } from "./target.js";

type JsonRpcId = string | number;
type JsonObject = Record<string, unknown>;

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

// JSON-RPC and MCP error codes.
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_PROTOCOL_VERSION = -32022;

/** How long clients may cache server/discover and tools/list results. */
const LIST_TTL_MS = 60 * 60 * 1000;

const INSTRUCTIONS =
  "Agent Ready scores how ready an online store is for AI shopping agents. Read a store's latest result with get_store_result before scanning; scan_store runs a new scan within the same limits as the website.";

const MODERN: readonly string[] = MODERN_PROTOCOL_VERSIONS;
const LEGACY: readonly string[] = LEGACY_PROTOCOL_VERSIONS;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function rpcError(id: JsonRpcId | null, code: number, message: string, status: number, data?: unknown): Response {
  return json({ jsonrpc: "2.0", id, error: { code, message, ...(data === undefined ? {} : { data }) } }, status);
}

/** Decodes the `=?base64?…?=` sentinel used for non-ASCII Mcp-Name values. */
function headerValue(value: string): string {
  const m = /^=\?base64\?(.*)\?=$/.exec(value);
  if (!m) return value;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(m[1] ?? ""), (c) => c.charCodeAt(0)));
  } catch {
    return value;
  }
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function handleMcp(env: Env, req: Request): Promise<Response> {
  let message: unknown;
  try {
    message = JSON.parse(await req.text());
  } catch {
    return rpcError(null, PARSE_ERROR, "Parse error: the body isn't JSON.", 400);
  }
  if (Array.isArray(message)) {
    return rpcError(null, INVALID_REQUEST, "Batched messages aren't supported. Send one message per request.", 400);
  }
  if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return rpcError(null, INVALID_REQUEST, "Invalid request: expected a JSON-RPC 2.0 request or notification.", 400);
  }

  // A notification (no id): nothing to answer. Accepted, no body.
  if (!("id" in message)) return new Response(null, { status: 202 });
  const id = message.id;
  if (typeof id !== "string" && typeof id !== "number") {
    return rpcError(null, INVALID_REQUEST, "Invalid request: the id must be a string or a number.", 400);
  }

  const method = message.method;
  const params = isObject(message.params) ? message.params : {};
  const meta = isObject(params._meta) ? params._meta : {};
  const headerVersion = req.headers.get("MCP-Protocol-Version");
  const requested = typeof meta[META_VERSION] === "string" ? (meta[META_VERSION] as string) : null;

  if (requested !== null || (headerVersion !== null && MODERN.includes(headerVersion))) {
    return modernRequest(env, req, id, method, params, requested, headerVersion);
  }
  return legacyRequest(env, req, id, method, params, headerVersion);
}

async function modernRequest(
  env: Env,
  req: Request,
  id: JsonRpcId,
  method: string,
  params: JsonObject,
  requested: string | null,
  headerVersion: string | null,
): Promise<Response> {
  if (requested === null || headerVersion !== requested) {
    return rpcError(
      id,
      HEADER_MISMATCH,
      `Header mismatch: MCP-Protocol-Version is ${headerVersion ?? "missing"} but _meta has ${requested ?? "no protocol version"}.`,
      400,
    );
  }
  if (!MODERN.includes(requested)) {
    return rpcError(id, UNSUPPORTED_PROTOCOL_VERSION, "Unsupported protocol version", 400, {
      supported: SUPPORTED_PROTOCOL_VERSIONS,
      requested,
    });
  }
  const methodHeader = req.headers.get("Mcp-Method");
  if (methodHeader === null || headerValue(methodHeader) !== method) {
    return rpcError(id, HEADER_MISMATCH, `Header mismatch: Mcp-Method is ${methodHeader ?? "missing"} but the body has ${method}.`, 400);
  }
  if (method === "tools/call") {
    const nameHeader = req.headers.get("Mcp-Name");
    if (nameHeader === null || headerValue(nameHeader) !== params.name) {
      return rpcError(id, HEADER_MISMATCH, `Header mismatch: Mcp-Name is ${nameHeader ?? "missing"} but the body names ${String(params.name)}.`, 400);
    }
  }

  const complete = (result: JsonObject) =>
    json({ jsonrpc: "2.0", id, result: { resultType: "complete", ...result, _meta: { [META_SERVER_INFO]: MCP_SERVER_INFO } } });

  switch (method) {
    case "server/discover":
      return complete({
        supportedVersions: SUPPORTED_PROTOCOL_VERSIONS,
        capabilities: { tools: {} },
        instructions: INSTRUCTIONS,
        ttlMs: LIST_TTL_MS,
        cacheScope: "public",
      });
    case "tools/list":
      return complete({ tools: MCP_TOOLS, ttlMs: LIST_TTL_MS, cacheScope: "public" });
    case "tools/call": {
      const outcome = await callTool(env, req, params);
      return "error" in outcome ? rpcError(id, INVALID_PARAMS, outcome.error, 200) : complete(outcome.result);
    }
    default:
      return rpcError(id, METHOD_NOT_FOUND, `Method not found: ${method}`, 404);
  }
}

async function legacyRequest(
  env: Env,
  req: Request,
  id: JsonRpcId,
  method: string,
  params: JsonObject,
  headerVersion: string | null,
): Promise<Response> {
  // Clients from 2025-06-18 on send MCP-Protocol-Version after initialize;
  // earlier clients don't, which is treated as 2025-03-26.
  if (method !== "initialize" && headerVersion !== null && !LEGACY.includes(headerVersion)) {
    return rpcError(id, INVALID_REQUEST, `Unsupported MCP-Protocol-Version: ${headerVersion}`, 400, {
      supported: SUPPORTED_PROTOCOL_VERSIONS,
    });
  }

  const ok = (result: JsonObject) => json({ jsonrpc: "2.0", id, result });
  switch (method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return ok({
        protocolVersion: LEGACY.includes(asked) ? asked : LEGACY[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: MCP_SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: MCP_TOOLS });
    case "tools/call": {
      const outcome = await callTool(env, req, params);
      return "error" in outcome ? rpcError(id, INVALID_PARAMS, outcome.error, 200) : ok(outcome.result);
    }
    default:
      return rpcError(id, METHOD_NOT_FOUND, `Method not found: ${method}`, 200);
  }
}

type ToolOutcome = { result: JsonObject } | { error: string };

/** A successful tool result: the JSON as text (for older clients) and as structured content. */
function toolResult(data: JsonObject, isError = false): ToolOutcome {
  return { result: { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, isError } };
}

async function callTool(env: Env, req: Request, params: JsonObject): Promise<ToolOutcome> {
  const name = params.name;
  const args = params.arguments === undefined ? {} : params.arguments;
  if (typeof name !== "string" || !MCP_TOOLS.some((t) => t.name === name)) {
    return { error: `Unknown tool: ${String(name)}` };
  }
  if (!isObject(args)) return { error: "Tool arguments must be an object." };

  switch (name) {
    case "get_store_result":
      return storeResult(env, args.domain);
    case "scan_store":
      return scanTool(env, req, args.domain, args.fresh);
    default:
      return leaderboard(env, args);
  }
}

async function storeResult(env: Env, rawDomain: unknown): Promise<ToolOutcome> {
  const host = typeof rawDomain === "string" ? parseStoreHost(rawDomain) : null;
  if (!host) return toolResult({ error: "invalid domain", domain: rawDomain ?? null }, true);
  const scan =
    (await latestScanForDomain(env, host)) ??
    (await readScanCache(env, await cacheKeyForUrl(targetFor(host).toString())));
  if (!scan) {
    return toolResult({
      domain: host,
      found: false,
      message: `${host} has no stored result yet. Use scan_store to scan it.`,
    });
  }
  return toolResult(scanSummary({ ...scan, meta: { ...scan.meta, cached: true } }));
}

async function scanTool(env: Env, req: Request, rawDomain: unknown, fresh: unknown): Promise<ToolOutcome> {
  if (fresh !== undefined && typeof fresh !== "boolean") {
    return toolResult({ error: "fresh must be true or false" }, true);
  }
  const outcome = await requestScan(env, req, typeof rawDomain === "string" ? rawDomain : undefined, fresh === true);
  switch (outcome.kind) {
    case "ok":
      return toolResult(scanSummary(outcome.scan));
    case "rate-limited":
      return toolResult({ error: outcome.error, retryAfter: outcome.retryAfterSeconds ?? 60 }, true);
    default:
      return toolResult({ error: "invalid domain", domain: rawDomain ?? null }, true);
  }
}

async function leaderboard(env: Env, args: JsonObject): Promise<ToolOutcome> {
  const period = args.period ?? "30d";
  const category = args.category;
  const limit = args.limit ?? 50;
  if (typeof period !== "string" || !(LEADERBOARD_PERIODS as readonly string[]).includes(period)) {
    return toolResult({ error: `period must be one of ${LEADERBOARD_PERIODS.join(", ")}` }, true);
  }
  if (category !== undefined && (typeof category !== "string" || !(LEADERBOARD_CATEGORIES as readonly string[]).includes(category))) {
    return toolResult({ error: `category must be one of ${LEADERBOARD_CATEGORIES.join(", ")}` }, true);
  }
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return toolResult({ error: "limit must be a whole number from 1 to 100" }, true);
  }
  const entries = await leaderboardEntries(env, {
    period: period as (typeof LEADERBOARD_PERIODS)[number],
    category: category as string | undefined,
    limit,
  });
  return toolResult({ period, category: category ?? null, entries });
}

/** A scan without its evidence: what an agent needs to report and fix. */
export function scanSummary(scan: StoredScan): JsonObject {
  const domain = new URL(scan.target).hostname;
  return {
    domain,
    resultUrl: resultPageUrl(domain),
    scannedAt: scan.scannedAt,
    cached: scan.meta.cached,
    methodology: scan.meta.methodology ?? null,
    score: {
      overall: scan.score.overall,
      grade: scan.score.grade,
      passed: scan.score.passed,
      total: scan.score.total,
      unscored: scan.score.unscored ?? 0,
      incomplete: scan.score.incomplete ?? false,
    },
    categories: scan.score.categories,
    checks: scan.results.map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      severity: r.severity,
      passed: r.passed,
      score: r.score,
      ...(r.unscored ? { unscored: r.unscored } : {}),
      detail: r.detail,
      ...(r.fixHint ? { fix: r.fixHint } : {}),
    })),
  };
}
