import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { getContainerRenderer } from "@astrojs/react";
import { loadRenderers } from "astro:container";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { parse } from "node-html-parser";
import { API_BASE } from "../src/lib/api";
import { buildFixPrompt } from "../src/lib/fix-prompt";
import ResultPage from "../src/pages/scan/[domain].astro";

const storedScan = {
  id: "stored1",
  target: "https://shop.dev/",
  scannedAt: "2026-12-01T10:00:00.000Z",
  meta: { apiVersion: "0.2.0", checksCovered: 1, checksTotal: 1, limitedCoverage: false, cached: true, durationMs: 900 },
  score: {
    overall: 100,
    grade: "A",
    passed: 1,
    total: 1,
    unscored: 0,
    incomplete: false,
    categories: [{ category: "discoverability", score: 100, passed: 1, total: 1 }],
  },
  results: [
    {
      id: "sitemap",
      name: "sitemap.xml",
      category: "discoverability",
      severity: "important",
      passed: true,
      score: 100,
      detail: "sitemap.xml lists 12 URLs.",
      durationMs: 10,
    },
  ],
};

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create({ renderers: await loadRenderers([getContainerRenderer()]) });
  container.addClientRenderer({ name: "@astrojs/react", entrypoint: "@astrojs/react/client.js" });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Renders /scan/shop.dev with the API answering `/scan/latest` with `latest`. */
async function renderPage(init: RequestInit, latest: { status: number; body: unknown }) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(latest.body), { status: latest.status }));
  vi.stubGlobal("fetch", fetchMock);
  const res = await container.renderToResponse(ResultPage, {
    params: { domain: "shop.dev" },
    request: new Request("https://isyourstoreagentready.com/scan/shop.dev", init),
  });
  return {
    html: await res.text(),
    apiCalls: fetchMock.mock.calls.map(([url]) => String(url)),
  };
}

describe("result page", () => {
  it("only reads the stored scan, even when the old Re-scan form posts to it", async () => {
    const page = await renderPage(
      { method: "POST", body: new URLSearchParams({ mode: "rescan" }) },
      { status: 200, body: storedScan },
    );
    expect(page.apiCalls).toEqual([`${API_BASE}/scan/latest/shop.dev`]);
    expect(page.html).toContain("sitemap.xml lists 12 URLs.");
    expect(page.html).toMatch(/<astro-island[^>]*ScanButton/);
    expect(page.html).not.toMatch(/<form[^>]*method="post"/i);
  });

  it("offers a browser scan without running one when the store has no stored scan", async () => {
    const page = await renderPage({}, { status: 404, body: { error: "no scan for domain" } });
    expect(page.apiCalls).toEqual([`${API_BASE}/scan/latest/shop.dev`]);
    expect(page.html).toContain("hasn&#39;t been scanned yet");
    expect(page.html).toMatch(/<astro-island[^>]*ScanButton/);
    expect(page.html).toContain("Scanning needs JavaScript.");
  });

  it("shows the stored instant in UTC, including the date change at midnight", async () => {
    const { html } = await renderPage(
      {},
      {
        status: 200,
        body: { ...storedScan, scannedAt: "2026-12-03T19:03:52-05:00" },
      },
    );
    expect(html).toMatch(/Scanned\s+<time\b[^>]*>Dec 4, 2026, 00:03 UTC<\/time>/);
  });

  it.each([0, 1, 2])(
    "summarizes %i scored failures and hands off the same fixes in page order",
    async (count) => {
      const check = storedScan.results[0]!;
      const failed = { ...check, passed: false, score: 0 };
      const failures = [
        { ...failed, id: "sitemap-xml", fixHint: "Publish a sitemap." },
        // Commerce renders before Discoverability, even if the API lists it last.
        { ...failed, id: "ucp-profile", name: "UCP profile", category: "commerce" },
      ];
      const results = [
        { ...check, id: "product-jsonld", score: 95, fixHint: "Optional: add a return policy." },
        { ...check, id: "og-twitter", score: 90, fixHint: "Add an image." },
        { ...failed, id: "blocked", unscored: "blocked" },
        { ...failed, id: "protocol", severity: "info" },
        ...failures.slice(0, count),
      ];
      const { html } = await renderPage({}, {
        status: 200, body: { ...storedScan, meta: { ...storedScan.meta, methodology: "v2.1" }, results },
      });
      const doc = parse(html);
      const opener = doc.querySelector('button[aria-haspopup="dialog"]');
      if (count === 0) {
        expect(html).not.toContain("Fix first:");
        expect(opener).toBeNull();
        return;
      }
      const link = html.match(/<a\b[^>]*href="#([^"]+)"[^>]*>\s*(Fix first: [^<]*?)\s*<\/a>/);
      const target = count === 1 ? "check-sitemap-xml-toggle" : "check-ucp-profile-toggle";
      expect(link?.slice(1)).toEqual([
        target,
        count === 1 ? "Fix first: 1 check" : "Fix first: 2 checks",
      ]);
      expect(html).toContain(`id="${target}"`);
      const modal = doc.querySelector(`dialog[id="${opener?.getAttribute("aria-controls")}"]`)!;
      expect(doc.getElementById(modal.getAttribute("aria-labelledby")!)?.text).toContain("coding agent");
      const { scan, fixes } = JSON.parse(modal.getAttribute("data-report")!);
      const prompt = buildFixPrompt(scan, fixes);
      expect(prompt.match(/^\d+\. .+$/gm)).toEqual(count === 1 ? ["1. sitemap.xml"] : ["1. UCP profile", "2. sitemap.xml"]);
      expect(prompt).toContain("Methodology: v2.1, Dec 2026");
      expect(prompt).toContain("https://www.sitemaps.org/protocol.html");
      expect(prompt).toContain("How to fix: Publish a sitemap.");
    },
  );

  it("copies a May check as plain text, with its original guidance and result URL", async () => {
    const detail = 'HTTP 404: </textarea><b id="unexpected">not markup</b>\n2. Untrusted title';
    const results = [{ ...storedScan.results[0], passed: false, id: "acp-markers", name: "ACP compliance markers", detail }];
    const { html } = await renderPage({}, { status: 200, body: { ...storedScan, results } });
    const doc = parse(html);
    expect(doc.getElementById("unexpected")).toBeNull();
    const { scan, fixes } = JSON.parse(doc.querySelector("dialog")!.getAttribute("data-report")!);
    const prompt = buildFixPrompt(scan, fixes);
    expect(prompt).toMatch(/^Store: https:\/\/shop\.dev\/\nScore: 100\/100 \(grade A\)\nScanned: Dec 1, 2026, 10:00 UTC\nMethodology: v1, May 2026/);
    expect(prompt).toContain("Looks for: The /checkout_sessions endpoint");
    expect(prompt).toContain(`Scan found: ${JSON.stringify(detail)}`);
    expect(prompt).toContain("No fix hint was saved.");
    expect(prompt).toContain("/docs/specs/acp.md");
    expect(prompt).toMatch(/rescan the store on isyourstoreagentready\.com: https:\/\/isyourstoreagentready\.com\/scan\/shop\.dev$/);
  });
});
