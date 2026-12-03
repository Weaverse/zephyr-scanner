import { describe, expect, it } from "vitest";
import { blockOf, looksLikeHtml, type Fetched } from "../src/util/http.js";

const response = (status: number, body = "", headers: Record<string, string> = {}): Fetched => {
  const h = new Headers(headers);
  return {
    url: "https://example.com/x",
    finalUrl: "https://example.com/x",
    status,
    headers: h,
    body,
    contentType: (h.get("content-type") ?? "").split(";")[0]!.trim(),
  };
};

describe("blockOf", () => {
  it.each([
    ["429", response(429), "rate-limited"],
    ["503 with Retry-After", response(503, "", { "retry-after": "30" }), "rate-limited"],
    ["403 HTML page", response(403, "<html>Access Denied</html>", { "content-type": "text/html" }), "blocked"],
    ["401 without body", response(401), "blocked"],
    ["challenge header on a 200", response(200, "<html></html>", { "cf-mitigated": "challenge" }), "blocked"],
    [
      "challenge page body",
      response(403, "<html><head><title>Just a moment...</title></head></html>", { "content-type": "text/html" }),
      "blocked",
    ],
    ["network error", { ...response(0), error: "timed out" }, "unreachable"],
  ])("treats %s as the scanner being stopped", (_name, fetched, reason) => {
    expect(blockOf(fetched)?.reason).toBe(reason);
  });

  it.each([
    ["404", response(404)],
    ["503 without Retry-After", response(503)],
    [
      "403 JSON error from the store's app",
      response(403, '{"error":"Shopify UCP profile unavailable"}', { "content-type": "application/json" }),
    ],
  ])("treats %s as the store's own answer", (_name, fetched) => {
    expect(blockOf(fetched)).toBeNull();
  });
});

describe("looksLikeHtml", () => {
  it("recognises HTML documents, including ones that start with a comment", () => {
    expect(looksLikeHtml("<!--\nBRAND\n-->\n<!doctype html>\n<html>")).toBe(true);
    expect(looksLikeHtml("  <html lang=\"en\">")).toBe(true);
    expect(looksLikeHtml("# Agent Instructions\n\n<html> in prose")).toBe(false);
  });
});
