import { getContainerRenderer } from "@astrojs/react";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { loadRenderers } from "astro:container";
import { afterEach, expect, it, vi } from "vitest";
import { withAgentSupport } from "../src/lib/agent";
import { formatScanDate } from "../src/lib/scan-date";
import Leaderboard from "../src/pages/leaderboard.astro";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("uses the UTC day even when the local clock has already crossed midnight", () => {
  vi.stubEnv("TZ", "Asia/Tokyo");
  expect(formatScanDate("2026-12-03T23:30:00Z")).toBe("Dec 3, 2026");
});

it("shows the same day in the initial table, the HTML fetched by the filter, and Markdown", async () => {
  let container = await AstroContainer.create({
    renderers: await loadRenderers([getContainerRenderer()]),
  });
  container.addClientRenderer({ name: "@astrojs/react", entrypoint: "@astrojs/react/client.js" });

  // The same instant, with different offsets so an unfiltered response cannot pass for both.
  let initial = "2026-12-03T23:30:00Z";
  let filtered = "2026-12-04T08:30:00+09:00";
  vi.stubGlobal("fetch", async (url: string) => {
    let period = new URL(url).searchParams.get("period");
    let scannedAt = period === "7d" ? filtered : initial;
    return Response.json({
      period,
      category: null,
      entries: [{ rank: 1, domain: "shop.dev", grade: "A", score: 96, scannedAt }],
    });
  });

  async function table(search = "") {
    let request = new Request(`https://fixture.test/leaderboard${search}`, {
      headers: { Accept: "text/html" },
    });
    return container.renderToString(Leaderboard, { request });
  }

  function scanTime(html: string) {
    return /<time\b[^>]*\bdatetime="([^"]+)"[^>]*>([^<]+)<\/time>/.exec(html)?.slice(1);
  }

  expect(scanTime(await table())).toEqual([initial, "Dec 3, 2026"]);
  let html = await table("?period=7d");
  expect(scanTime(html)).toEqual([filtered, "Dec 3, 2026"]);

  let markdown = await withAgentSupport(
    new Request("https://fixture.test/leaderboard?period=7d", {
      headers: { Accept: "text/markdown" },
    }),
    new Response(html, { headers: { "Content-Type": "text/html" } }),
  );
  expect(await markdown.text()).toMatch(/\/scan\/shop\.dev\)[^\n]*\|\s*Dec 3, 2026\s*\|/);
});
