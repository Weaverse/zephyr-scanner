import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { getContainerRenderer } from "@astrojs/react";
import { loadRenderers } from "astro:container";
import { beforeAll, describe, expect, it } from "vitest";
import About from "../src/pages/about.astro";

// The header used to keep its seven links on one line, so pages laid out
// about 716 px wide on a 390 px phone. Measured in a browser for the PR; this
// pins the rendered markup that lets the header and footer wrap.
let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create({ renderers: await loadRenderers([getContainerRenderer()]) });
});

const render = () => container.renderToString(About, { request: new Request("https://isyourstoreagentready.com/about") });

describe("layout on phones", () => {
  it("lets the header nav and the footer wrap instead of overflowing a narrow screen", async () => {
    const html = await render();
    const header = /<header[^>]*>\s*<div class="([^"]*)"/.exec(html)?.[1] ?? "";
    const nav = /<nav aria-label="Main" class="([^"]*)"/.exec(html)?.[1] ?? "";
    const footer = /<footer[^>]*>\s*<div class="([^"]*)"/.exec(html)?.[1] ?? "";
    for (const classes of [header, nav, footer]) expect(classes.split(/\s+/)).toContain("flex-wrap");
  });
});
