import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MCP_TOOLS, SUPPORTED_PROTOCOL_VERSIONS } from "@agent-ready/discovery";
import { app } from "../src/index.js";
import type { Env } from "../src/env.js";

// JSON bodies are read loosely in these tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const originalFetch = globalThis.fetch;
let fetchMock: ReturnType<typeof vi.fn>;

// A store with robots.txt and an empty sitemap; everything else is 404.
beforeEach(() => {
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(typeof input === "string" ? input : input.toString()).pathname;
    if (path === "/robots.txt") return new Response("User-agent: *\nAllow: /\n", { status: 200 });
    if (path === "/sitemap.xml") return new Response("<urlset></urlset>", { status: 200 });
    return new Response("", { status: 404 });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** In-memory KV with the get/put the API uses. */
function memoryKv(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { data, get: async (k: string) => data.get(k) ?? null, put: async (k: string, v: string) => void data.set(k, v) };
}

/** D1 stand-in: `first()` returns `latest`, `all()` returns `rows`. */
function fakeDb(opts: { latest?: Record<string, unknown> | null; rows?: Array<Record<string, unknown>> } = {}) {
  const statements: string[] = [];
  const stmt = {
    bind: () => stmt,
    run: async () => (statements.push("run"), {}),
    first: async () => opts.latest ?? null,
    all: async () => ({ results: opts.rows ?? [] }),
  };
  return { statements, prepare: (sql: string) => (statements.push(sql.trim()), stmt) };
}

const storedScan = {
  id: "abc123def456",
  target: "https://shop.dev/",
  scannedAt: "2026-12-01T10:00:00.000Z",
  meta: { apiVersion: "0.3.0", methodology: "v2", checksCovered: 18, checksTotal: 18, limitedCoverage: false, cached: false, durationMs: 900 },
  score: {
    overall: 64,
    grade: "C",
    passed: 1,
    total: 2,
    unscored: 0,
    incomplete: false,
    categories: [{ category: "discoverability", score: 64, passed: 1, total: 2, unscored: 0 }],
  },
  results: [
    { id: "sitemap", name: "sitemap.xml", category: "discoverability", severity: "important", passed: true, score: 100, detail: "Lists 12 URLs.", evidence: { urls: 12 }, durationMs: 5 },
    { id: "llms-txt", name: "llms.txt", category: "discoverability", severity: "nice-to-have", passed: false, score: 0, detail: "No /llms.txt.", fixHint: "Publish /llms.txt.", durationMs: 5 },
  ],
};

const IP = "203.0.113.7";
const MODERN = "2026-07-28";

/** POSTs one JSON-RPC message. `modern` adds the 2026-07-28 _meta and headers. */
async function rpc(env: Partial<Env>, method: string, params: Record<string, unknown> = {}, opts: { modern?: boolean; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "CF-Connecting-IP": IP,
  };
  let body = { ...params };
  if (opts.modern) {
    body = { ...body, _meta: { "io.modelcontextprotocol/protocolVersion": MODERN } };
    headers["MCP-Protocol-Version"] = MODERN;
    headers["Mcp-Method"] = method;
    if (method === "tools/call") headers["Mcp-Name"] = String(params.name);
  }
  const res = await app.request(
    "/mcp",
    { method: "POST", headers: { ...headers, ...opts.headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: body }) },
    env as Env,
  );
  return { res, body: res.status === 202 ? null : ((await res.json()) as Json) };
}

const call = (env: Partial<Env>, name: string, args: Record<string, unknown>, modern = false) =>
  rpc(env, "tools/call", { name, arguments: args }, { modern });

describe("MCP, legacy clients (initialize handshake)", () => {
  it("negotiates the client's version on initialize and lists the three tools", async () => {
    const init = await rpc({}, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    expect(init.res.status).toBe(200);
    expect(init.res.headers.get("content-type")).toContain("application/json");
    expect(init.res.headers.get("mcp-session-id")).toBeNull();
    expect(init.body.result).toMatchObject({
      protocolVersion: "2025-06-18",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "agent-ready", title: "Agent Ready", version: "1.0.0" },
    });

    const fallback = await rpc({}, "initialize", { protocolVersion: "2024-01-01" });
    expect(fallback.body.result.protocolVersion).toBe("2025-11-25");

    const note = await app.request("/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }, {});
    expect(note.status).toBe(202);
    expect(await note.text()).toBe("");

    const list = await rpc({}, "tools/list", {}, { headers: { "MCP-Protocol-Version": "2025-06-18" } });
    expect(list.body.result.tools).toEqual(MCP_TOOLS);
  });

  it("rejects an unsupported MCP-Protocol-Version header with 400", async () => {
    const { res, body } = await rpc({}, "tools/list", {}, { headers: { "MCP-Protocol-Version": "2024-01-01" } });
    expect(res.status).toBe(400);
    expect(body.error.data.supported).toEqual(SUPPORTED_PROTOCOL_VERSIONS);
  });
});

describe("MCP, 2026-07-28 clients (per-request _meta)", () => {
  it("answers server/discover and tools/list with resultType, server info and cache hints", async () => {
    const discover = await rpc({}, "server/discover", {}, { modern: true });
    expect(discover.res.status).toBe(200);
    expect(discover.body.result).toMatchObject({
      resultType: "complete",
      supportedVersions: SUPPORTED_PROTOCOL_VERSIONS,
      capabilities: { tools: {} },
      cacheScope: "public",
      _meta: { "io.modelcontextprotocol/serverInfo": { name: "agent-ready", version: "1.0.0" } },
    });
    expect(discover.body.result.ttlMs).toBeGreaterThan(0);

    const list = await rpc({}, "tools/list", {}, { modern: true });
    expect(list.body.result).toMatchObject({ resultType: "complete", tools: MCP_TOOLS, cacheScope: "public" });
  });

  it("rejects headers that are missing or disagree with the body (HeaderMismatch)", async () => {
    const missing = await rpcWithout("Mcp-Method");
    const version = await rpc({}, "tools/list", {}, { modern: true, headers: { "MCP-Protocol-Version": "2025-11-25" } });
    const name = await rpc({}, "tools/call", { name: "get_leaderboard", arguments: {} }, { modern: true, headers: { "Mcp-Name": "scan_store" } });
    for (const { res, body } of [missing, version, name]) {
      expect(res.status).toBe(400);
      expect(body.error.code).toBe(-32020);
    }
  });

  it("names its supported versions when asked for one it doesn't speak, and 404s an unknown method", async () => {
    const res = await app.request(
      "/mcp",
      {
        method: "POST",
        headers: { "MCP-Protocol-Version": "2099-01-01", "Mcp-Method": "tools/list" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2099-01-01" } } }),
      },
      {},
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: number; data: { supported: string[]; requested: string } } };
    expect(body.error).toMatchObject({ code: -32022, data: { supported: SUPPORTED_PROTOCOL_VERSIONS, requested: "2099-01-01" } });

    const unknown = await rpc({}, "resources/list", {}, { modern: true });
    expect(unknown.res.status).toBe(404);
    expect(unknown.body.error.code).toBe(-32601);
  });
});

/** A modern tools/list without one of its required headers. */
async function rpcWithout(header: string) {
  const headers: Record<string, string> = { "MCP-Protocol-Version": MODERN, "Mcp-Method": "tools/list" };
  delete headers[header];
  const res = await app.request(
    "/mcp",
    { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": MODERN } } }) },
    {},
  );
  return { res, body: (await res.json()) as Json };
}

describe("MCP tools", () => {
  it("get_store_result returns the latest stored scan without evidence, and never scans", async () => {
    const env = { DB: fakeDb({ latest: { id: storedScan.id, scanned_at: storedScan.scannedAt } }), SCANS: memoryKv({ [`scan:${storedScan.id}`]: JSON.stringify(storedScan) }) };
    for (const modern of [false, true]) {
      const { body } = await call(env as Partial<Env>, "get_store_result", { domain: "https://shop.dev/products/x" }, modern);
      const result = body.result;
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toMatchObject({
        domain: "shop.dev",
        resultUrl: "https://isyourstoreagentready.com/scan/shop.dev",
        scannedAt: storedScan.scannedAt,
        cached: true,
        score: { overall: 64, grade: "C", passed: 1, total: 2 },
      });
      expect(result.structuredContent.checks[1]).toEqual({
        id: "llms-txt", name: "llms.txt", category: "discoverability", severity: "nice-to-have", passed: false, score: 0, detail: "No /llms.txt.", fix: "Publish /llms.txt.",
      });
      expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
      expect(result.content[0].text).not.toContain("evidence");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("get_store_result says when a store has no result, and flags an invalid domain", async () => {
    const none = await call({ DB: fakeDb() } as Partial<Env>, "get_store_result", { domain: "shop.dev" });
    expect(none.body.result).toMatchObject({ isError: false, structuredContent: { domain: "shop.dev", found: false } });
    const bad = await call({}, "get_store_result", { domain: "localhost" });
    expect(bad.body.result).toMatchObject({ isError: true, structuredContent: { error: "invalid domain" } });
  });

  it("scan_store runs and records a scan, then serves it from the hour's cache", async () => {
    const kv = memoryKv();
    const env = { DB: fakeDb(), SCANS: kv } as Partial<Env>;
    const first = await call(env, "scan_store", { domain: "shop.dev" });
    expect(first.body.result.isError).toBe(false);
    expect(first.body.result.structuredContent).toMatchObject({ domain: "shop.dev", cached: false });
    expect(fetchMock).toHaveBeenCalled();
    expect([...kv.data.keys()].some((k) => k.startsWith(`rl:ip:${IP}:`))).toBe(true);

    fetchMock.mockClear();
    const second = await call(env, "scan_store", { domain: "shop.dev" }, true);
    expect(second.body.result.structuredContent).toMatchObject({ domain: "shop.dev", cached: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("scan_store shares GET /scan's per-IP quota and reports the wait when it's used up", async () => {
    const hourKey = (k: string) => k.startsWith(`rl:ip:${IP}:`);
    const kv = memoryKv();
    const env = { DB: fakeDb(), SCANS: kv } as Partial<Env>;
    // One scan through the MCP tool counts against the same key /scan reads.
    await call(env, "scan_store", { domain: "shop.dev", fresh: true });
    const key = [...kv.data.keys()].find(hourKey)!;
    expect(kv.data.get(key)).toBe("1");

    kv.data.set(key, "10");
    fetchMock.mockClear();
    const limited = await call(env, "scan_store", { domain: "other.dev", fresh: true });
    expect(limited.body.result.isError).toBe(true);
    expect(limited.body.result.structuredContent.error).toBe("rate limit exceeded");
    expect(limited.body.result.structuredContent.retryAfter).toBeGreaterThan(0);
    const viaHttp = await app.request("/scan?url=other.dev&fresh=true", { headers: { "CF-Connecting-IP": IP } }, env as Env);
    expect(viaHttp.status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("get_leaderboard returns ranked stores and rejects an unknown period", async () => {
    const env = { DB: fakeDb({ rows: [{ domain: "shop.dev", overall: 64, grade: "C", scanned_at: storedScan.scannedAt }] }) } as Partial<Env>;
    const ok = await call(env, "get_leaderboard", { period: "all", limit: 10 });
    expect(ok.body.result.structuredContent).toEqual({
      period: "all",
      category: null,
      entries: [{ rank: 1, domain: "shop.dev", score: 64, grade: "C", scannedAt: storedScan.scannedAt }],
    });
    const bad = await call(env, "get_leaderboard", { period: "1y" });
    expect(bad.body.result.isError).toBe(true);
  });
});

describe("MCP, bad requests", () => {
  it.each([
    ["a body that isn't JSON", "{not json", 400, -32700],
    ["a batch", JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "tools/list" }]), 400, -32600],
    ["a message without jsonrpc 2.0", JSON.stringify({ id: 1, method: "tools/list" }), 400, -32600],
  ])("rejects %s", async (_, raw, status, code) => {
    const res = await app.request("/mcp", { method: "POST", body: raw }, {});
    expect(res.status).toBe(status);
    expect(((await res.json()) as { error: { code: number } }).error.code).toBe(code);
  });

  it("answers an unknown tool with invalid params and GET with 405", async () => {
    const unknown = await call({}, "delete_everything", {});
    expect(unknown.body.error.code).toBe(-32602);
    const get = await app.request("/mcp", {}, {});
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
  });
});
