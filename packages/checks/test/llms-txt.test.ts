import { describe, expect, it } from "vitest";
import { llmsTxtCheck } from "../src/llms-txt.js";
import { runCheck } from "../src/index.js";
import { ctxFor } from "./helpers/mock-fetch.js";

const markdown = `# Example Store\n\n${"Agents can browse products at /products/{handle}. ".repeat(6)}`;

describe("llms-txt check", () => {
  it("passes a Markdown llms.txt", async () => {
    const r = await runCheck(
      llmsTxtCheck,
      ctxFor({ "/llms.txt": { body: markdown, headers: { "content-type": "text/markdown; charset=utf-8" } } }),
    );
    expect(r.passed).toBe(true);
    expect(r.score).toBe(100);
  });

  it("fails an app that answers /llms.txt with its HTML page", async () => {
    const r = await runCheck(
      llmsTxtCheck,
      ctxFor({
        "/llms.txt": {
          body: `<!DOCTYPE html><html><head><title>Store</title></head><body>${"x".repeat(500)}</body></html>`,
          headers: { "content-type": "text/html; charset=utf-8" },
        },
      }),
    );
    expect(r.passed).toBe(false);
    expect(r.score).toBe(0);
    expect(r.detail).toMatch(/HTML/);
    expect(r.fixHint).toBeDefined();
  });

  it("fails a file served with a non-text content type", async () => {
    const r = await runCheck(
      llmsTxtCheck,
      ctxFor({ "/llms.txt": { body: markdown, headers: { "content-type": "application/octet-stream" } } }),
    );
    expect(r.passed).toBe(false);
  });

  it("fails when /llms.txt is missing", async () => {
    const r = await runCheck(llmsTxtCheck, ctxFor({}));
    expect(r.passed).toBe(false);
    expect(r.detail).toMatch(/404/);
  });
});
