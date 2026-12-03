import type { APIContext } from "astro";
import { afterEach, describe, expect, it, vi } from "vitest";
import { API_BASE } from "../src/lib/api";
import { GET as sitemap } from "../src/pages/sitemap.xml";

afterEach(() => {
  vi.unstubAllGlobals();
});

const board = {
  period: "all",
  category: null,
  entries: [
    { rank: 1, domain: "allbirds.com", score: 95, grade: "A", scannedAt: "2026-12-03T10:03:52.083Z" },
    { rank: 2, domain: "kith.com", score: 94, grade: "A", scannedAt: "2026-12-02T08:00:00.000Z" },
    { rank: 3, domain: "junk.com&quot", score: 50, grade: "D", scannedAt: "2026-12-02T08:00:00.000Z" },
  ],
};

describe("sitemap.xml", () => {
  it("lists the site's pages and every leaderboard store's result page with its latest scan date", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(board), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await sitemap({} as APIContext);
    const xml = await res.text();
    expect(res.headers.get("Content-Type")).toBe("application/xml; charset=utf-8");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${API_BASE}/leaderboard?period=all&limit=100`);
    expect(xml).toContain("<url><loc>https://isyourstoreagentready.com/methodology</loc></url>");
    expect(xml).toContain(
      "<url><loc>https://isyourstoreagentready.com/scan/allbirds.com</loc><lastmod>2026-12-03T10:03:52.083Z</lastmod></url>",
    );
    expect(xml).toContain("<url><loc>https://isyourstoreagentready.com/scan/kith.com</loc><lastmod>2026-12-02T08:00:00.000Z</lastmod></url>");
    expect(xml).not.toContain("junk.com");
    expect(xml.match(/<url>/g)).toHaveLength(8 + 2);
  });

  it("still lists the site's pages when the leaderboard is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    const xml = await (await sitemap({} as APIContext)).text();
    expect(xml.match(/<url>/g)).toHaveLength(8);
    expect(xml).not.toContain("/scan/");
  });
});
