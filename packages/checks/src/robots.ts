import type { Check } from "./types.js";
import { blockOf, blockedResult, fetchText, looksLikeHtml } from "./util/http.js";
import { evaluateAccess, parseRobots } from "./util/robots.js";

export type AgentPurpose = "search" | "user";

/**
 * AI search crawlers and user-triggered agents whose access decides this
 * check (Weaverse/isyourstoreagentready#4). Sources: OpenAI, Anthropic, Perplexity,
 * Google, Amazon and Meta crawler documentation.
 */
export const AI_AGENTS: ReadonlyArray<{ token: string; operator: string; purpose: AgentPurpose }> = [
  { token: "OAI-SearchBot", operator: "OpenAI", purpose: "search" },
  { token: "Claude-SearchBot", operator: "Anthropic", purpose: "search" },
  { token: "PerplexityBot", operator: "Perplexity", purpose: "search" },
  { token: "Amzn-SearchBot", operator: "Amazon", purpose: "search" },
  { token: "Meta-WebIndexer", operator: "Meta", purpose: "search" },
  { token: "ChatGPT-User", operator: "OpenAI", purpose: "user" },
  { token: "Claude-User", operator: "Anthropic", purpose: "user" },
  { token: "Perplexity-User", operator: "Perplexity", purpose: "user" },
  { token: "Google-Agent", operator: "Google", purpose: "user" },
  { token: "Amzn-User", operator: "Amazon", purpose: "user" },
  { token: "meta-externalfetcher", operator: "Meta", purpose: "user" },
];

/**
 * Training crawlers: shown for information, never scored. Blocking them is a
 * content policy choice and doesn't stop shopping agents.
 */
export const TRAINING_CRAWLERS: ReadonlyArray<{ token: string; operator: string }> = [
  { token: "GPTBot", operator: "OpenAI" },
  { token: "ClaudeBot", operator: "Anthropic" },
  { token: "Google-Extended", operator: "Google" },
  { token: "Applebot-Extended", operator: "Apple" },
  { token: "CCBot", operator: "Common Crawl" },
  { token: "meta-externalagent", operator: "Meta" },
];

/** Paths an agent needs to reach: the storefront and product pages. */
export const AGENT_PATHS = ["/", "/products/"];

// Every agent allowed earns 90 and passes; any blocked agent caps the check
// at 50 (scaled by the share still allowed), below the pass mark. A Sitemap
// line adds 10 either way.
const ALL_ALLOWED_POINTS = 90;
const PARTIAL_MAX_POINTS = 50;
const SITEMAP_POINTS = 10;
const SITEMAP_HINT =
  "Add a Sitemap: line to robots.txt so agents can find your product URLs.";

export const robotsCheck: Check = {
  id: "robots-txt",
  name: "robots.txt allows AI agents",
  category: "discoverability",
  severity: "important",
  async run(ctx) {
    const url = new URL("/robots.txt", ctx.origin).toString();
    const res = await fetchText(ctx, url);
    const block = blockOf(res);
    if (block) return blockedResult(block);

    const total = AI_AGENTS.length;

    if (res.status >= 500) {
      return {
        passed: false,
        score: 0,
        detail: `/robots.txt answered HTTP ${res.status}. Crawlers that follow the robots.txt standard treat an unreachable robots.txt as "disallow everything".`,
        evidence: { status: res.status },
        fixHint: "Make /robots.txt load reliably: HTTP 200 with your rules, or 404 if you have none.",
      };
    }

    // No robots.txt (any other 4xx) or an HTML page in its place: no rules
    // apply, so every agent is allowed by default.
    if (res.status !== 200 || looksLikeHtml(res.body)) {
      const why =
        res.status !== 200
          ? `No robots.txt (HTTP ${res.status})`
          : "/robots.txt returned an HTML page instead of robots rules";
      return {
        passed: true,
        score: ALL_ALLOWED_POINTS,
        detail: `${why}, so all ${total} AI search and user-triggered agents are allowed by default. No Sitemap line.`,
        evidence: { status: res.status, rulesFound: false, sitemapLine: false },
        fixHint: SITEMAP_HINT,
      };
    }

    const robots = parseRobots(res.body);
    const agents = AI_AGENTS.map((a) => {
      const decisions = AGENT_PATHS.map((path) => evaluateAccess(robots, a.token, path));
      const blockedBy = decisions.find((d) => !d.allowed);
      return {
        agent: a.token,
        operator: a.operator,
        purpose: a.purpose,
        allowed: !blockedBy,
        group: (blockedBy ?? decisions[0])?.group ?? null,
        ...(blockedBy?.rule ? { blockedBy: `Disallow: ${blockedBy.rule.pattern}` } : {}),
      };
    });
    const allowed = agents.filter((a) => a.allowed).length;
    const blocked = agents.filter((a) => !a.allowed).map((a) => a.agent);
    const sitemapLine = robots.sitemaps.length > 0;
    const accessPoints =
      allowed === total ? ALL_ALLOWED_POINTS : Math.round((PARTIAL_MAX_POINTS * allowed) / total);
    const score = accessPoints + (sitemapLine ? SITEMAP_POINTS : 0);

    const access =
      blocked.length === 0
        ? `All ${total} AI search and user-triggered agents may crawl / and /products/.`
        : `robots.txt blocks ${blocked.length} of ${total} AI search and user-triggered agents from / or /products/: ${blocked.join(", ")}.`;

    // Information only: training crawler policy and Content-Signal lines
    // (https://contentsignals.org/).
    const trainingCrawlers = TRAINING_CRAWLERS.map((c) => ({
      agent: c.token,
      operator: c.operator,
      allowed: evaluateAccess(robots, c.token, "/").allowed,
    }));
    const trainingBlocked = trainingCrawlers.filter((c) => !c.allowed).map((c) => c.agent);
    const contentSignals = robots.other.filter((o) => o.field === "content-signal").map((o) => o.value);
    const info = [
      `Training crawlers blocked (not scored): ${trainingBlocked.length > 0 ? trainingBlocked.join(", ") : "none"}.`,
      ...(contentSignals.length > 0 ? [`Content-Signal: ${contentSignals.join("; ")}.`] : []),
    ];

    return {
      passed: score >= 60,
      score,
      detail: `${access} Sitemap line: ${sitemapLine ? "yes" : "no"}. ${info.join(" ")}`,
      evidence: {
        status: res.status,
        sizeBytes: res.body.length,
        sitemapLine,
        agents,
        trainingCrawlers,
        contentSignals,
      },
      fixHint:
        blocked.length > 0
          ? `Remove the Disallow rules that stop ${blocked.join(", ")} from reaching / and /products/ (in their own User-agent group or under User-agent: *). Agents that follow robots.txt skip pages they are blocked from.`
          : sitemapLine
            ? undefined
            : SITEMAP_HINT,
    };
  },
};
