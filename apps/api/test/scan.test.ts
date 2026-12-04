import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/index.js";
import { runChangeDetection } from "../src/cron.js";
import { scanStore } from "../src/scan.js";
import type { Env } from "../src/env.js";
import type { StoredScan } from "../src/storage.js";

const originalFetch = globalThis.fetch;
let fetchMock: ReturnType<typeof vi.fn>;

function storeFetch(status = 404) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    const path = new URL(url).pathname;
    if (status === 404 && path === "/robots.txt") {
      return new Response("User-agent: *\nAllow: /\nSitemap: https://shop.dev/sitemap.xml\n", { status: 200 });
    }
    if (status === 404 && path === "/sitemap.xml") {
      return new Response("<urlset></urlset>", { status: 200 });
    }
    // A long Retry-After means the scan doesn't wait to retry.
    return new Response("", { status, headers: status === 429 ? { "retry-after": "600" } : {} });
  });
}

beforeEach(() => {
  fetchMock = storeFetch();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** In-memory stand-in for the D1 calls the API makes. */
function fakeDb(rows: Array<Record<string, unknown>> = []) {
  const statements: string[] = [];
  const db = {
    statements,
    prepare(sql: string) {
      const stmt = {
        bind: () => stmt,
        run: async () => {
          statements.push(sql.trim());
          return {};
        },
        first: async () => null,
        all: async () => ({ results: rows }),
      };
      return stmt;
    },
  };
  return db;
}

const envWith = (db: ReturnType<typeof fakeDb>) => ({ DB: db }) as unknown as Env;

describe("GET /scan", () => {
  it("rejects when url is missing", async () => {
    const res = await app.request("/scan", {}, {});
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/missing url/);
  });

  it.each(["example.com&quot", "allbirds.com%22%3E", "null", "localhost", "127.0.0.1", ":::"])(
    "rejects %s without scanning or recording anything",
    async (junk) => {
      const db = fakeDb();
      const res = await app.request(`/scan?url=${encodeURIComponent(junk)}`, {}, envWith(db));
      expect(res.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(db.statements).toEqual([]);
    },
  );

  it("scans the store's origin and records a complete scan", async () => {
    const db = fakeDb();
    const res = await app.request("/scan?url=https://shop.dev/products/x", {}, envWith(db));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      id: string;
      target: string;
      meta: { apiVersion: string; methodology: string; checksCovered: number; checksTotal: number; cached: boolean };
      score: { grade: string; incomplete: boolean };
      results: Array<{ id: string }>;
    };
    expect(body.target).toBe("https://shop.dev/");
    expect(body.meta.apiVersion).toBe("0.3.0");
    expect(body.meta.methodology).toBe("v2.1");
    expect(body.meta.checksTotal).toBe(body.results.length);
    expect(body.meta.checksCovered).toBe(body.results.length);
    expect(body.meta.cached).toBe(false);
    expect(body.score.incomplete).toBe(false);
    expect(db.statements.some((s) => s.startsWith("INSERT INTO scans"))).toBe(true);
  });

  // The result page scans from the visitor's browser and reads these 429s
  // cross-origin: the reason picks its message and retryAfter is the wait.
  it.each([
    ["the store was scanned in the last 5 minutes", "rl:url:", String(Date.now() - 60_000), "scan rate-limited for this URL"],
    ["the visitor's hourly quota is used up", "rl:ip:", "10", "rate limit exceeded"],
  ])("tells a browser when %s", async (_, keyPrefix, stored, error) => {
    const kv = {
      get: async (key: string) => (key.startsWith(keyPrefix) ? stored : null),
      put: async () => undefined,
    };
    const res = await app.request(
      "/scan?url=shop.dev&fresh=true",
      { headers: { Origin: "https://isyourstoreagentready.com" } },
      { DB: fakeDb(), SCANS: kv } as unknown as Env,
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const body = (await res.json()) as { error: string; retryAfter: number };
    expect(body.error).toBe(error);
    expect(body.retryAfter).toBeGreaterThan(0);
    expect(res.headers.get("retry-after")).toBe(String(body.retryAfter));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps an incomplete scan (store rate-limited us) off the leaderboard", async () => {
    globalThis.fetch = storeFetch(429) as unknown as typeof fetch;
    const db = fakeDb();
    const res = await app.request("/scan?url=shop.dev", {}, envWith(db));
    const body = (await res.json()) as { score: { incomplete: boolean; unscored: number } };
    expect(body.score.incomplete).toBe(true);
    expect(db.statements.some((s) => s.startsWith("INSERT INTO scans"))).toBe(false);
  });
});

describe("GET /", () => {
  it("returns service info", async () => {
    const res = await app.request("/", {}, {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      name: string;
      endpoints: string[];
    };
    expect(body.name).toBe("agent-ready-scanner");
    expect(body.endpoints.length).toBeGreaterThan(0);
  });
});

describe("GET /scan/:id", () => {
  it("404s when no scan exists for the id and no KV binding", async () => {
    const res = await app.request("/scan/nonexistent", {}, {});
    expect(res.status).toBe(404);
  });
});

describe("GET /scan/latest/:domain", () => {
  it("returns 404 without scanning when the domain has no stored scan", async () => {
    const res = await app.request("/scan/latest/shop.dev", {}, envWith(fakeDb()));
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects junk hostnames", async () => {
    const res = await app.request("/scan/latest/example.com&quot", {}, {});
    expect(res.status).toBe(400);
  });
});

describe("GET /badge/:filename", () => {
  it("400s when filename does not end with .svg", async () => {
    const res = await app.request("/badge/example.com", {}, {});
    expect(res.status).toBe(400);
  });

  it("404s when no scan exists for the domain", async () => {
    const res = await app.request("/badge/unknown.example.svg", {}, {});
    expect(res.status).toBe(404);
  });
});

describe("GET /leaderboard", () => {
  it("returns empty entries when D1 is unbound", async () => {
    const res = await app.request("/leaderboard", {}, {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      period: string;
      entries: unknown[];
    };
    expect(body.entries).toEqual([]);
  });

  it("normalizes invalid period to 30d", async () => {
    const res = await app.request("/leaderboard?period=lifetime", {}, {});
    const body = (await res.json()) as { period: string };
    expect(body.period).toBe("30d");
  });

});

describe("request pacing", () => {
  it("spaces nightly store requests without slowing the visitor's four parallel requests", async () => {
    vi.useFakeTimers();
    try {
      for (const scheduled of [false, true]) {
        let active = 0;
        let peak = 0;
        const starts: number[] = [];
        globalThis.fetch = (async (url: RequestInfo | URL) => {
          starts.push(Date.now());
          peak = Math.max(peak, ++active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active--;
          return fetchMock(url);
        }) as typeof fetch;
        const task = scanStore("shop.dev", scheduled ? new AbortController().signal : undefined);
        await vi.runAllTimersAsync();
        await task;
        expect(peak).toBe(scheduled ? 1 : 4);
        if (scheduled) expect(Math.min(...starts.slice(1).map((t, i) => t - starts[i]!))).toBeGreaterThanOrEqual(250);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("change detection", () => {
  type HistoryRow = { last_overall: number; last_grade: string; last_critical_passed: number };

  /** D1 stand-in that keeps scan_history rows. */
  function historyDb(rows: Record<string, HistoryRow>) {
    return {
      prepare(sql: string) {
        let args: unknown[] = [];
        const stmt = {
          bind: (...a: unknown[]) => ((args = a), stmt),
          first: async () => (sql.includes("FROM scan_history") ? (rows[String(args[0])] ?? null) : null),
          run: async () => {
            if (sql.includes("INSERT INTO scan_history")) {
              const [domain, overall, grade, critical] = args;
              rows[String(domain)] = {
                last_overall: Number(overall),
                last_grade: String(grade),
                last_critical_passed: Number(critical),
              };
            }
            return {};
          },
        };
        return stmt;
      },
    };
  }

  // The checks in the stored scans below. Tests mark some of them unscored.
  const CHECKS = [
    { id: "ucp-profile", name: "UCP profile", category: "commerce", severity: "critical" },
    { id: "cart-permalink", name: "Cart permalink hands off to checkout", category: "checkout", severity: "important" },
    { id: "markdown-nego", name: "Markdown for agents", category: "content", severity: "nice-to-have" },
    { id: "webmcp", name: "WebMCP tools for browser agents", category: "commerce", severity: "nice-to-have" },
    { id: "mcp-card", name: "MCP server card", category: "commerce", severity: "info" },
  ];

  /** A stored scan of shop.dev for the cron to reuse, so no store is fetched. */
  function storedScan(overall: number, unscored: Record<string, string> = {}): StoredScan {
    return {
      id: "scan1",
      target: "https://shop.dev/",
      scannedAt: "2026-12-10T02:00:00.000Z",
      meta: { apiVersion: "0.2.0", checksCovered: 1, checksTotal: 1, limitedCoverage: false, cached: false, durationMs: 1 },
      score: { overall, grade: overall >= 90 ? "A" : overall >= 60 ? "C" : "D", passed: 1, total: 1, incomplete: false, categories: [] },
      results: CHECKS.map((c) => ({
        ...c,
        passed: !unscored[c.id],
        score: unscored[c.id] ? 0 : 100,
        detail: "",
        durationMs: 1,
        ...(unscored[c.id] ? { unscored: unscored[c.id] } : {}),
      })),
    } as unknown as StoredScan;
  }

  /** A subscriber to shop.dev whose history was scored before SCORING_REVISION. */
  function subscriberBeforeRevision() {
    const history: Record<string, HistoryRow> = {
      "shop.dev": { last_overall: 59, last_grade: "D", last_critical_passed: 0 },
    };
    const kv = new Map<string, string>();
    const env = {
      DB: historyDb(history),
      AGENT_SECRET: "test",
      SCANS: {
        get: async (k: string, type?: string) => type === "json" ? JSON.parse(kv.get(k) ?? "null") : kv.get(k) ?? null,
        put: async (k: string, v: string) => void kv.set(k, v),
      },
    } as unknown as Env;
    const emails: Array<Record<string, string>> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/contacts/list")) {
        return new Response(JSON.stringify({ contacts: [{ email: "a@example.org", shopDomain: "shop.dev" }] }));
      }
      if (url.includes("/api/contacts/event")) {
        emails.push(JSON.parse(String(init?.body)).properties);
        return new Response("{}");
      }
      throw new Error(`unexpected request ${url}`);
    }) as unknown as typeof fetch;
    const run = (overall: number, unscored: Record<string, string> = {}) => {
      const scan = storedScan(overall, unscored);
      kv.set("cron:result:2026-12-10:shop.dev", JSON.stringify({ scanId: scan.id, retryAfter: null }));
      kv.set(`scan:${scan.id}`, JSON.stringify(scan));
      return runChangeDetection(env, Date.parse("2026-12-10T05:15:00Z"));
    };
    return { history, kv, emails, run };
  }

  it("re-baselines a store that was inconclusive on the first run after a scoring change on its next conclusive scan, without an email", async () => {
    const sub = subscriberBeforeRevision();
    // The store rate-limited a critical check.
    expect(await sub.run(40, { "ucp-profile": "rate-limited" })).toMatchObject({ inconclusive: 1 });
    expect(sub.history["shop.dev"]!.last_overall).toBe(59);

    expect(await sub.run(95)).toMatchObject({ rebaselined: 1, alerted: 0 });
    expect(sub.history["shop.dev"]!.last_overall).toBe(95);
    expect(sub.emails).toEqual([]);
  });

  it("alerts as usual once a store has been re-baselined", async () => {
    const sub = subscriberBeforeRevision();
    expect(await sub.run(95)).toMatchObject({ rebaselined: 1, alerted: 0 });
    expect(sub.emails).toEqual([]);

    expect(await sub.run(80)).toMatchObject({ alerted: 1 });
    expect(sub.emails).toEqual([expect.objectContaining({ domain: "shop.dev", beforeScore: "95", afterScore: "80" })]);
  });

  it("ignores a scan in which the store rate-limited a non-critical check, then compares with the old baseline", async () => {
    const sub = subscriberBeforeRevision();
    expect(await sub.run(80)).toMatchObject({ rebaselined: 1 });
    const baseline = sub.kv.get("cron:alert-baseline:shop.dev");

    // Without the blocked check the score renormalizes to 90, though the store didn't change.
    expect(await sub.run(90, { "cart-permalink": "rate-limited" })).toMatchObject({ inconclusive: 1, alerted: 0 });
    expect(sub.history["shop.dev"]!.last_overall).toBe(80);
    expect(sub.kv.get("cron:alert-baseline:shop.dev")).toBe(baseline);

    // The block clears: compared with the original baseline, nothing changed.
    expect(await sub.run(80)).toMatchObject({ quiet: 1 });
    expect(sub.emails).toEqual([]);
  });

  it("re-baselines quietly when a check stops being testable for a lasting reason", async () => {
    const sub = subscriberBeforeRevision();
    expect(await sub.run(80)).toMatchObject({ rebaselined: 1 });
    expect(await sub.run(90, { "cart-permalink": "no-sample" })).toMatchObject({ rebaselined: 1, alerted: 0 });
    expect(await sub.run(90, { "cart-permalink": "no-sample" })).toMatchObject({ quiet: 1 });
    expect(sub.emails).toEqual([]);
  });

  it.each([
    ["cart-permalink", "no-sample"],
    // Hydrogen storefronts that load Shopify's WebMCP tools in the browser.
    ["webmcp", "runtime-only"],
    // Information-only checks don't count toward the score, blocked or not.
    ["mcp-card", "rate-limited"],
  ])(
    "still alerts on a genuine change while %s stays unscored (%s)",
    async (check, reason) => {
      const sub = subscriberBeforeRevision();
      expect(await sub.run(70, { [check]: reason })).toMatchObject({ rebaselined: 1 });
      expect(await sub.run(60, { [check]: reason })).toMatchObject({ alerted: 1 });
      expect(sub.emails).toEqual([expect.objectContaining({ domain: "shop.dev", beforeScore: "70", afterScore: "60" })]);
    },
  );
});
