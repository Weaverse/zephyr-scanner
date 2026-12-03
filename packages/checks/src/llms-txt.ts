import type { Check } from "./types.js";
import { blockOf, blockedResult, fetchText, looksLikeHtml } from "./util/http.js";

const TEXT_TYPES = new Set(["text/markdown", "text/x-markdown", "text/plain"]);

export const llmsTxtCheck: Check = {
  id: "llms-txt",
  name: "llms.txt manifest for agents",
  category: "content",
  severity: "nice-to-have",
  async run(ctx) {
    const url = new URL("/llms.txt", ctx.origin).toString();
    const res = await fetchText(ctx, url);
    const block = blockOf(res);
    if (block) return blockedResult(block);
    if (res.status !== 200) {
      return {
        passed: false,
        score: 0,
        detail:
          res.status === 404 || res.status === 410
            ? `llms.txt not found (HTTP ${res.status}).`
            : `/llms.txt answered HTTP ${res.status}.`,
        evidence: { status: res.status },
        fixHint:
          "Publish /llms.txt summarizing your store, key products, and policies. Agents use it as a quick index.",
      };
    }

    const html = looksLikeHtml(res.body);
    if (html || !TEXT_TYPES.has(res.contentType)) {
      return {
        passed: false,
        score: 0,
        detail: html
          ? "/llms.txt returned an HTML page, not a Markdown or plain-text file."
          : `/llms.txt returned ${res.contentType || "no content type"}, not text/markdown or text/plain.`,
        evidence: { status: res.status, contentType: res.contentType, sizeBytes: res.body.length },
        fixHint:
          "Serve /llms.txt as Markdown (text/markdown) or plain text (text/plain). An app that answers unknown paths with its HTML page does not count.",
      };
    }

    return {
      passed: true,
      score: res.body.length > 200 ? 100 : 60,
      detail: `llms.txt present (${res.body.length} bytes, ${res.contentType}).`,
      evidence: { status: res.status, contentType: res.contentType, sizeBytes: res.body.length },
    };
  },
};
