import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { getContainerRenderer } from "@astrojs/react";
import { loadRenderers } from "astro:container";
import { beforeAll, describe, expect, it } from "vitest";
import About from "../src/pages/about.astro";

// The header used to keep its seven links on one line, so pages laid out
// about 716 px wide on a 390 px phone. Measured in a browser for the PR; this
// pins the rendered markup that keeps the header and footer inside a narrow
// screen: their rows wrap, and the nav's single row of links scrolls by itself.
let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create({ renderers: await loadRenderers([getContainerRenderer()]) });
});

const render = () => container.renderToString(About, { request: new Request("https://isyourstoreagentready.com/about") });

describe("layout on phones", () => {
  it("wraps the header and footer and scrolls the nav's row inside itself instead of overflowing a narrow screen", async () => {
    const html = await render();
    const classes = (pattern: RegExp) => (pattern.exec(html)?.[1] ?? "").split(/\s+/);
    for (const row of [/<header[^>]*>\s*<div class="([^"]*)"/, /<footer[^>]*>\s*<div class="([^"]*)"/]) {
      expect(classes(row)).toContain("flex-wrap");
    }
    expect(classes(/<nav aria-label="Main"[^>]*class="([^"]*)"/)).toContain("overflow-x-auto");
  });
});
