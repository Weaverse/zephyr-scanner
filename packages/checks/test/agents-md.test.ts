import { describe, expect, it } from "vitest";
import { agentsMdCheck } from "../src/agents-md.js";
import { runCheck } from "../src/index.js";
import { ctxFor, fixture } from "./helpers/mock-fetch.js";

const md = (body: string) => ({ body, headers: { "content-type": "text/markdown; charset=utf-8" } });
const html404 = {
  body: "<!DOCTYPE html><html><head><title>Not found</title></head><body>404</body></html>",
  status: 404,
  headers: { "content-type": "text/html" },
};

describe("agents-md check", () => {
  it("passes Shopify's default agents.md, which links the UCP profile, policies and sitemap", async () => {
    const r = await runCheck(agentsMdCheck, ctxFor({ "/agents.md": md(fixture("agents-md", "shopify-agents.md")) }));
    expect(r.passed).toBe(true);
    expect(r.score).toBe(100);
    expect(r.evidence).toMatchObject({ path: "/agents.md", pointsTo: { ucpProfile: true, policies: true, sitemap: true } });
  });

  it("falls back to llms.txt and scores what it points to", async () => {
    const r = await runCheck(
      agentsMdCheck,
      ctxFor({ "/agents.md": html404, "/llms.txt": md("# Store\n\nBrowse products at /sitemap.xml.") }),
    );
    expect(r.passed).toBe(true);
    expect(r.score).toBe(70);
    expect(r.fixHint).toMatch(/UCP profile/);
  });

  it("fails an app that answers both paths with its HTML page", async () => {
    const htmlPage = {
      body: `<!DOCTYPE html><html><body>${"x".repeat(500)}</body></html>`,
      headers: { "content-type": "text/html; charset=utf-8" },
    };
    const r = await runCheck(agentsMdCheck, ctxFor({ "/agents.md": htmlPage, "/llms.txt": htmlPage }));
    expect(r.passed).toBe(false);
    expect(r.score).toBe(0);
    expect(r.detail).toMatch(/HTML page/);
  });

  it("fails a file served with a non-text content type", async () => {
    const r = await runCheck(
      agentsMdCheck,
      ctxFor({ "/llms.txt": { body: "# Store", headers: { "content-type": "application/octet-stream" } } }),
    );
    expect(r.passed).toBe(false);
  });
});
