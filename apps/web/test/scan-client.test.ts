import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_BASE } from "../src/lib/api";
import { autoScanOnLoad, requestAutoScan, runScan, scanMessage } from "../src/lib/scan-client";

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("sessionStorage", memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** "done" when the page should load the stored scan, otherwise what it tells the visitor. */
async function scan(fresh: boolean): Promise<string> {
  const outcome = await runScan("shop.dev", { fresh });
  return outcome.kind === "done" ? "done" : scanMessage(outcome);
}

describe("scanning from the browser", () => {
  it("asks the API for a scan, skipping its cache for Re-scan", async () => {
    fetchMock.mockImplementation(async () => json(200, { target: "https://shop.dev/", score: { overall: 81 } }));
    expect(await scan(false)).toBe("done");
    expect(await scan(true)).toBe("done");
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      `${API_BASE}/scan?url=shop.dev`,
      `${API_BASE}/scan?url=shop.dev&fresh=true`,
    ]);
  });

  it("says when the store was scanned in the last 5 minutes, with the wait from Retry-After", async () => {
    fetchMock.mockResolvedValue(
      json(429, { error: "scan rate-limited for this URL", retryAfter: 42 }, { "Retry-After": "42" }),
    );
    expect(await scan(true)).toBe("This store was scanned in the last 5 minutes. Try again in 42 seconds.");
  });

  it("says when the visitor ran too many scans, reading the wait from the body when Retry-After is hidden", async () => {
    // Cross-origin, browsers hide Retry-After because the API doesn't expose it.
    fetchMock.mockResolvedValue(json(429, { error: "rate limit exceeded", retryAfter: 1234 }));
    expect(await scan(false)).toBe("You've run too many scans this hour. Try again in about 21 minutes.");
  });

  it.each([
    ["the API fails", () => Promise.resolve(json(500, { error: "internal error" }))],
    ["the request fails", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("asks the visitor to try again when %s", async (_, respond) => {
    fetchMock.mockImplementation(respond);
    expect(await scan(false)).toBe("The scan didn't finish. Please try again.");
  });
});

describe("starting a scan as the result page loads", () => {
  it("starts once after the homepage form, and only when the store has no stored scan", () => {
    requestAutoScan("shop.dev");
    expect(autoScanOnLoad("shop.dev", true)).toBe(true);
    expect(autoScanOnLoad("shop.dev", true)).toBe(false);

    requestAutoScan("shop.dev");
    expect(autoScanOnLoad("shop.dev", false)).toBe(false);
  });

  it("never starts on a plain visit", () => {
    expect(autoScanOnLoad("shop.dev", true)).toBe(false);
    requestAutoScan("other.dev");
    expect(autoScanOnLoad("shop.dev", true)).toBe(false);
  });
});
