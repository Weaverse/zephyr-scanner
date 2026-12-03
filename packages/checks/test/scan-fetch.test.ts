import { describe, expect, it, vi } from "vitest";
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

  /**
   * Concurrency 2: /a gets a 429 (Retry-After 2) and starts a cooldown, /b is
   * still in flight, /c waits in the queue. The test ends the cooldown and
   * finishes /b by hand.
   */
  function cooldownScenario() {
    const calls: string[] = [];
    let finishB!: (res: Response) => void;
    let signalB: AbortSignal | undefined;
    const base = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith("/a") && calls.filter((c) => c.endsWith("/a")).length === 1) {
        return new Response("", { status: 429, headers: { "retry-after": "2" } });
      }
      if (url.endsWith("/b")) {
        signalB = init?.signal ?? undefined;
        return new Promise<Response>((resolve) => (finishB = resolve));
      }
      return new Response("ok", { status: 200 });
    }) as typeof globalThis.fetch;
    const waits: number[] = [];
    let endCooldown!: () => void;
    const cooldownEnded = new Promise<void>((resolve) => (endCooldown = resolve));
    const f = createScanFetch(base, {
      concurrency: 2,
      sleep: async (ms) => {
        waits.push(ms);
        await cooldownEnded;
      },
    });
    const a = f("https://example.com/a");
    const b = f("https://example.com/b");
    const c = f("https://example.com/c");
    return { calls, waits, a, b, c, endCooldown, finishB: (res: Response) => finishB(res), signalB: () => signalB };
  }

  it("holds queued requests until a 429's cooldown ends", async () => {
    const s = cooldownScenario();
    await vi.waitFor(() => expect(s.waits).toEqual([2000]));
    s.finishB(new Response("b", { status: 200 }));
    await s.b;
    // /b's slot is free, but /c isn't sent while the store asked to slow down.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(s.calls).toEqual(["https://example.com/a", "https://example.com/b"]);

    s.endCooldown();
    expect((await s.a).status).toBe(200);
    expect((await s.c).status).toBe(200);
    expect(s.calls.slice(2).sort()).toEqual(["https://example.com/a", "https://example.com/c"]);
  });

  it("lets a request already in flight finish during a cooldown", async () => {
    const s = cooldownScenario();
    await vi.waitFor(() => expect(s.waits).toEqual([2000]));
    s.finishB(new Response("b", { status: 200 }));
    expect(await (await s.b).text()).toBe("b");
    expect(s.signalB()?.aborted).toBe(false);
    s.endCooldown();
    await Promise.all([s.a, s.c]);
  });

  it("spends at most maxCooldownMs of a scan in cooldowns, then stops retrying", async () => {
    const base = countingFetch(() => new Response("", { status: 429, headers: { "retry-after": "2" } }));
    const waits: number[] = [];
    const f = createScanFetch(base.fetch, { maxCooldownMs: 6000, sleep: async (ms) => void waits.push(ms) });
    const statuses = await Promise.all(Array.from({ length: 6 }, (_, i) => f(`https://example.com/${i}`).then((r) => r.status)));
    expect(statuses).toEqual([429, 429, 429, 429, 429, 429]);
    expect(waits).toEqual([2000, 2000, 2000]);
    expect(base.calls).toHaveLength(6 + 3);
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
