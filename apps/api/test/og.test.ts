import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { renderLeaderboardOgSvg, renderOgSvg, type OgInput } from "../src/og.js";

const STORE: OgInput = {
  domain: "forward-shopify-hydrogen.vercel.app",
  score: 62,
  grade: "C",
  scannedAt: "2026-12-03T12:00:00Z",
  categories: [
    { category: "content", score: 0 },
    { category: "commerce", score: 75 },
  ],
};

function textNodes(svg: string) {
  return Array.from(svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g), ([node, attrs, value]) => ({
    node,
    value,
    attrs: Object.fromEntries(
      Array.from(attrs!.matchAll(/([\w-]+)="([^"]*)"/g), (m) => [m[1], m[2]]),
    ),
  }));
}

describe("store share image", () => {
  it("uses the display, body, label and number faces for the approved scorecard", () => {
    let nodes = textNodes(renderOgSvg(STORE));
    for (let [value, family, weight] of [
      ["Agent Ready", "Space Grotesk", "700"],
      [STORE.domain, "Space Grotesk", "700"],
      ["C", "Space Grotesk", "700"],
      ["Scanned Dec 3, 2026", "Geist", "400"],
      ["Commerce", "Geist", "600"],
      ["62", "Geist Mono", "600"],
    ]) {
      expect(nodes.find((n) => n.value === value)?.attrs, value).toMatchObject({
        "font-family": family,
        "font-weight": weight,
      });
    }
    expect(
      nodes.filter((n) => n.value === "Commerce" || n.value === "Content").map((n) => n.value),
    ).toEqual(["Commerce", "Content"]);
  });

  beforeAll(async () => {
    let wasm = createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm");
    await initWasm(readFileSync(wasm));
  });

  it("fits short, wide and maximum-length hostnames within the headline, with the suffix still visible", () => {
    let font = readFileSync(
      new URL("../src/fonts/space-grotesk/SpaceGrotesk-Bold.ttf", import.meta.url),
    );
    let medium = "w".repeat(60) + ".com";
    let max = ["w".repeat(63), "w".repeat(63), "w".repeat(63), "w".repeat(60)].join(".");
    for (let domain of [STORE.domain, medium, max]) {
      let svg = renderOgSvg({ ...STORE, domain });
      let heading = textNodes(svg).find((n) => n.value === domain || n.value?.includes("…"))!;
      let size = Number(heading.attrs["font-size"]);
      if (domain === STORE.domain) expect(size).toBe(52);
      if (domain === medium) {
        expect(size).toBeLessThan(52);
        expect(size).toBeGreaterThan(20);
      }
      if (domain === max) {
        expect(size).toBe(20);
        expect(heading.value).toMatch(/^w+.*….*w+$/);
        expect(svg).toContain(`<title>${domain}</title>`);
      }
      // Measure actual glyphs, not a second copy of the production fit calculation.
      let renderer = new Resvg(
        `<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="220">${heading.node}</svg>`,
        { font: { loadSystemFonts: false, fontBuffers: [font] } },
      );
      let box = renderer.innerBBox()!;
      try {
        expect(box.width).toBeGreaterThan(0);
        expect(box.x + box.width).toBeLessThanOrEqual(1136);
      } finally {
        box.free();
        renderer.free();
      }
    }
  });

  it("escapes dynamic labels and domains as XML text", () => {
    let svg = renderOgSvg({
      ...STORE,
      domain: "a&b.shop",
      categories: [{ category: 'Books < gifts & "art"', score: 42 }],
    });
    expect(svg).toContain(">Books &lt; gifts &amp; &quot;art&quot;</text>");
    expect(svg).toContain(">a&amp;b.shop</text>");
    expect(svg).toContain("/scan/a&amp;b.shop</text>");
  });
});

it("shows the first eight leaderboard rows with each store's rank, grade and score", () => {
  let rows = Array.from({ length: 9 }, (_, i) => ({
    rank: i + 1,
    domain: `shop-${i + 1}.com`,
    grade: i < 3 ? ("A" as const) : ("B" as const),
    score: 92 - i,
  }));
  let values = textNodes(renderLeaderboardOgSvg(rows)).map((n) => n.value);
  let first = values.indexOf("1");
  expect(values.slice(first, values.indexOf("isyourstoreagentready.com/leaderboard"))).toEqual(
    rows.slice(0, 8).flatMap((r) => [String(r.rank), r.domain, r.grade, String(r.score)]),
  );
});
