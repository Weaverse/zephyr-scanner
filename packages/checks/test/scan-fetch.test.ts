import { describe, expect, it } from "vitest";
import { createScanFetch, retryDelayMs } from "../src/util/scan-fetch.js";

function countingFetch(respond: (url: string, n: number) => Response) {
  const calls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const accept = new Headers(init?.headers).get("accept");
    calls.push(accept ? `${url} [${accept}]` : url);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight--;
    return respond(url, calls.length);
  }) as typeof globalThis.fetch;
  return { fetch, calls, maxInFlight: () => maxInFlight };
}

describe("createScanFetch", () => {
  it("sends each URL once per scan and shares the body, keyed by Accept", async () => {
    const base = countingFetch(() => new Response("home", { status: 200 }));
    const f = createScanFetch(base.fetch);
    const bodies = await Promise.all([
      f("https://example.com/").then((r) => r.text()),
      f("https://example.com/").then((r) => r.text()),
      f("https://example.com/", { headers: { Accept: "text/markdown" } }).then((r) => r.text()),
    ]);
    expect(bodies).toEqual(["home", "home", "home"]);
    expect(base.calls).toEqual(["https://example.com/", "https://example.com/ [text/markdown]"]);
  });

  it("treats an origin with and without its trailing slash as one URL", async () => {
    const base = countingFetch(() => new Response("home", { status: 200 }));
    const f = createScanFetch(base.fetch);
    await Promise.all([f("https://Example.com"), f("https://example.com/")]);
    expect(base.calls).toEqual(["https://example.com/"]);
  });

  it("retries a 429 once after Retry-After", async () => {
    const waits: number[] = [];
    const base = countingFetch((_url, n) =>
      n === 1
        ? new Response("slow down", { status: 429, headers: { "retry-after": "2" } })
        : new Response("ok", { status: 200 }),
    );
    const f = createScanFetch(base.fetch, { sleep: async (ms) => void waits.push(ms) });
    const res = await f("https://example.com/robots.txt");
    expect(res.status).toBe(200);
    expect(waits).toEqual([2000]);
    expect(base.calls).toHaveLength(2);
  });

  it("does not retry when Retry-After is longer than the cap", async () => {
    const base = countingFetch(
      () => new Response("", { status: 429, headers: { "retry-after": "600" } }),
    );
    const f = createScanFetch(base.fetch, { sleep: async () => undefined });
    expect((await f("https://example.com/sitemap.xml")).status).toBe(429);
    expect(base.calls).toHaveLength(1);
  });

  it("keeps at most `concurrency` requests in flight", async () => {
    const base = countingFetch(() => new Response("", { status: 200 }));
    const f = createScanFetch(base.fetch, { concurrency: 2 });
    await Promise.all(Array.from({ length: 8 }, (_, i) => f(`https://example.com/${i}`)));
    expect(base.calls).toHaveLength(8);
    expect(base.maxInFlight()).toBe(2);
  });
});

describe("retryDelayMs", () => {
  it("reads seconds and HTTP dates, defaulting to one second", () => {
    expect(retryDelayMs(null, 3000)).toBe(1000);
    expect(retryDelayMs("1", 3000)).toBe(1000);
    expect(retryDelayMs("Thu, 03 Dec 2026 00:00:02 GMT", 3000, Date.parse("Thu, 03 Dec 2026 00:00:00 GMT"))).toBe(2000);
    expect(retryDelayMs("120", 3000)).toBeNull();
  });
});
