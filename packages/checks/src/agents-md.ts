import type { Check, CheckContext } from "./types.js";
import { blockOf, blockedResult, fetchText, looksLikeHtml, type Block } from "./util/http.js";

const TEXT_TYPES = new Set(["text/markdown", "text/x-markdown", "text/plain"]);

/** What the file should point agents to, with the points each earns. */
const POINTERS: ReadonlyArray<{ key: string; label: string; points: number; test: RegExp }> = [
  { key: "ucpProfile", label: "the UCP profile", points: 15, test: /\/\.well-known\/ucp/i },
  { key: "policies", label: "store policies", points: 15, test: /\/policies\/|\bpolic(?:y|ies)\b/i },
  { key: "sitemap", label: "the sitemap", points: 10, test: /sitemap\.xml/i },
];
const FILE_POINTS = 60;

type Probe =
  | { kind: "ok"; path: string; body: string; contentType: string }
  | { kind: "blocked"; block: Block }
  | { kind: "bad"; path: string; why: string };

async function probe(ctx: Pick<CheckContext, "origin" | "fetch">, path: string): Promise<Probe> {
  const res = await fetchText(ctx, new URL(path, ctx.origin).toString());
  const block = blockOf(res);
  if (block) return { kind: "blocked", block };
  if (res.status !== 200) return { kind: "bad", path, why: `${path} answered HTTP ${res.status}` };
  if (looksLikeHtml(res.body)) return { kind: "bad", path, why: `${path} returned an HTML page` };
  if (!TEXT_TYPES.has(res.contentType)) {
    return { kind: "bad", path, why: `${path} returned ${res.contentType || "no content type"}` };
  }
  return { kind: "ok", path, body: res.body, contentType: res.contentType };
}

/**
 * The agent-facing description of the store. Shopify serves /agents.md
 * (canonical) and mirrors it at /llms.txt
 * (https://shopify.dev/changelog/posts/customize-llmstxt-llms-fulltxt-and-agentsmd).
 * The file must be Markdown or plain text, not an HTML page.
 */
export const agentsMdCheck: Check = {
  id: "agents-md",
  name: "agents.md or llms.txt for agents",
  category: "content",
  severity: "nice-to-have",
  async run(ctx) {
    const agents = await probe(ctx, "/agents.md");
    const file = agents.kind === "ok" ? agents : await probe(ctx, "/llms.txt");
    if (file.kind === "blocked") return blockedResult(file.block);
    if (file.kind === "bad") {
      if (agents.kind === "blocked") return blockedResult(agents.block);
      const reasons = [agents, file].map((p) => (p.kind === "bad" ? p.why : "")).filter(Boolean);
      return {
        passed: false,
        score: 0,
        detail: `No agents.md or llms.txt: ${reasons.join("; ")}.`,
        evidence: { reasons },
        fixHint:
          "Publish /agents.md (or /llms.txt) as Markdown that tells agents how to shop your store: link your UCP profile (/.well-known/ucp), your policies and /sitemap.xml. Shopify themes serve one by default; an app that answers unknown paths with its HTML page does not count.",
      };
    }

    const found = POINTERS.filter((p) => p.test.test(file.body));
    const missing = POINTERS.filter((p) => !found.includes(p));
    const score = FILE_POINTS + found.reduce((sum, p) => sum + p.points, 0);
    return {
      passed: true,
      score,
      detail: `${file.path} found (${file.body.length} bytes, ${file.contentType}). Points agents to: ${found.map((p) => p.label).join(", ") || "none of the UCP profile, store policies or the sitemap"}.`,
      evidence: {
        path: file.path,
        contentType: file.contentType,
        sizeBytes: file.body.length,
        pointsTo: Object.fromEntries(POINTERS.map((p) => [p.key, found.includes(p)])),
        linksShopSkill: /SKILL\.md/i.test(file.body),
      },
      fixHint:
        missing.length > 0
          ? `Add ${missing.map((p) => p.label).join(", ")} to ${file.path} so agents can find them.`
          : undefined,
    };
  },
};
