import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { getContainerRenderer } from "@astrojs/react";
import { loadRenderers } from "astro:container";
import { beforeAll, describe, expect, it } from "vitest";
import { LINK_HEADER, prefersMarkdown, withAgentSupport } from "../src/lib/agent";
import HomePage from "../src/pages/index.astro";

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create({ renderers: await loadRenderers([getContainerRenderer()]) });
  container.addClientRenderer({ name: "@astrojs/react", entrypoint: "@astrojs/react/client.js" });
});

const page = `<!doctype html><html><head><title>Agent Ready | About</title>
<meta name="description" content="What Agent Ready checks &amp; why.">
<link rel="canonical" href="https://isyourstoreagentready.com/about"></head>
<body><header><nav><a href="/hydrogen">Hydrogen</a></nav></header>
<main><h1>About Agent Ready</h1><p>A <strong>free</strong> scanner. See <a href="/methodology">the methodology</a>.</p>
<form><input name="url"><button>Scan</button></form><svg><text>icon</text></svg>
<astro-island><button>Copy link</button></astro-island><script>track()</script></main>
<footer>MIT licensed</footer></body></html>`;

const htmlResponse = () => new Response(page, { status: 200, headers: { "Content-Type": "text/html", Vary: "Accept-Encoding" } });
const get = (accept?: string, method = "GET") =>
  new Request("https://isyourstoreagentready.com/about", { method, headers: accept ? { Accept: accept } : {} });

describe("Accept negotiation", () => {
  it.each([
    ["text/markdown", true],
    ["text/markdown, text/html;q=0.9", true],
    ["text/html, text/markdown;q=0.9", false],
    ["text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", false],
    ["text/markdown;q=0", false],
    [null, false],
  ])("Accept %j prefers Markdown: %s", (accept, expected) => {
    expect(prefersMarkdown(accept)).toBe(expected);
  });
});

describe("HTML pages for agents", () => {
  it("send the Link header with the API catalog, OpenAPI, sitemap and llms.txt, and Vary: Accept", async () => {
    const res = await withAgentSupport(get("text/html"), htmlResponse());
    expect(res.headers.get("Content-Type")).toBe("text/html");
    expect(res.headers.get("Vary")).toBe("Accept-Encoding, Accept");
    const link = res.headers.get("Link") ?? "";
    expect(link).toBe(LINK_HEADER);
    expect(link).toContain('</.well-known/api-catalog>; rel="api-catalog"');
    expect(link).toContain('</openapi.json>; rel="service-desc"');
    expect(link).toContain('</sitemap.xml>; rel="describedby"; type="application/xml"');
    expect(link).toContain('</llms.txt>; rel="describedby"; type="text/plain"');
    expect(await res.text()).toBe(page);
  });

  it("answer Accept: text/markdown with the page's content as Markdown", async () => {
    const res = await withAgentSupport(get("text/markdown"), htmlResponse());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(res.headers.get("Vary")).toContain("Accept");
    expect(res.headers.get("Link")).toBe(LINK_HEADER);
    const md = await res.text();
    expect(md).toBe(
      [
        "---",
        'title: "Agent Ready | About"',
        'description: "What Agent Ready checks & why."',
        "url: https://isyourstoreagentready.com/about",
        "---",
        "",
        "# About Agent Ready",
        "",
        "A **free** scanner. See [the methodology](/methodology).",
        "",
      ].join("\n"),
    );
  });

  it("answer HEAD for Markdown with headers only, and leave other responses alone", async () => {
    const head = await withAgentSupport(get("text/markdown", "HEAD"), htmlResponse());
    expect(head.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(await head.text()).toBe("");
    const json = new Response("{}", { headers: { "Content-Type": "application/json" } });
    expect(await withAgentSupport(get("text/markdown"), json)).toBe(json);
  });

  it("link the ARD manifest from the head, at the ARD path and at the predecessor path isitagentready.com reads", async () => {
    const html = await container.renderToString(HomePage, { request: get() });
    expect(html).toContain('<link rel="ard" href="/.well-known/ard.json" type="application/json">');
    expect(html).toContain('<link rel="ai-catalog" href="/.well-known/ai-catalog.json" type="application/json">');
  });

  it("turn the rendered home page into Markdown with its headings and without the scan form", async () => {
    const html = await container.renderToString(HomePage, { request: get() });
    const res = await withAgentSupport(get("text/markdown"), new Response(html, { headers: { "Content-Type": "text/html" } }));
    const md = await res.text();
    expect(md).toMatch(/^---\ntitle: "Agent Ready \| Is your store agent-ready\?"\n/);
    expect(md).toContain("url: https://isyourstoreagentready.com/");
    expect(md).toMatch(/^# .*Shopify built the rails/m);
    expect(md).not.toMatch(/<\/?(script|svg|form|astro-island)/);
    expect(md).not.toContain("hydrogen.astro");
  });
});
