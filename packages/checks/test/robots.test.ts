import { describe, expect, it } from "vitest";
import { AI_AGENTS, robotsCheck } from "../src/robots.js";
import { runCheck } from "../src/index.js";
import { evaluateAccess, parseRobots } from "../src/util/robots.js";
import { ctxFor, fixture } from "./helpers/mock-fetch.js";

type Agents = { agents: Array<{ agent: string; allowed: boolean; group: string | null }> };

describe("robots-txt check", () => {
  it("passes Shopify's default robots.txt: every agent is allowed through User-agent: *", async () => {
    const r = await runCheck(
      robotsCheck,
      ctxFor({ "/robots.txt": fixture("robots-txt", "shopify-default.txt") }),
    );
    expect(r.passed).toBe(true);
    expect(r.score).toBe(100);
    const { agents } = r.evidence as Agents;
    expect(agents).toHaveLength(AI_AGENTS.length);
    expect(agents.every((a) => a.allowed && a.group === "*")).toBe(true);
  });

  it("lists agents that are blocked by their own group, and names them in the fix", async () => {
    const r = await runCheck(
      robotsCheck,
      ctxFor({ "/robots.txt": fixture("robots-txt", "blocks-agents.txt") }),
    );
    const { agents } = r.evidence as Agents;
    const blocked = agents.filter((a) => !a.allowed).map((a) => a.agent);
    expect(blocked).toEqual(["OAI-SearchBot", "ChatGPT-User"]);
    expect(r.score).toBe(Math.round((50 * 9) / 11) + 10);
    expect(r.passed).toBe(false);
    expect(r.fixHint).toContain("OAI-SearchBot, ChatGPT-User");
  });

  it("fails a disallow-all file even when it names AI bots elsewhere", async () => {
    const r = await runCheck(
      robotsCheck,
      ctxFor({ "/robots.txt": fixture("robots-txt", "only-one-agent.txt") }),
    );
    const { agents } = r.evidence as Agents;
    expect(agents.filter((a) => a.allowed).map((a) => a.agent)).toEqual([
      "Claude-SearchBot",
      "Claude-User",
    ]);
    expect(r.passed).toBe(false);
  });

  it("treats a missing robots.txt as allow-all, with a Sitemap hint", async () => {
    const r = await runCheck(robotsCheck, ctxFor({}));
    expect(r.passed).toBe(true);
    expect(r.score).toBe(90);
    expect(r.fixHint).toMatch(/Sitemap/);
  });

  it("leaves the check unscored on a 429 instead of reporting robots.txt as missing", async () => {
    const r = await runCheck(
      robotsCheck,
      ctxFor({ "/robots.txt": { body: "Too Many Requests", status: 429 } }),
    );
    expect(r.unscored).toBe("rate-limited");
    expect(r.detail).toMatch(/429/);
    expect(r.detail).not.toMatch(/not found/i);
  });

  it("fails when robots.txt errors, since crawlers then assume full disallow", async () => {
    const r = await runCheck(
      robotsCheck,
      ctxFor({ "/robots.txt": { body: "oops", status: 500 } }),
    );
    expect(r.unscored).toBeUndefined();
    expect(r.score).toBe(0);
  });
});

describe("robots.txt rules", () => {
  it("uses the longest matching pattern, Allow on ties, with * and $", () => {
    const robots = parseRobots(
      "User-agent: *\nDisallow: /\nAllow: /$\nAllow: /products/\nDisallow: /products/*.json$\n",
    );
    expect(evaluateAccess(robots, "Any", "/").allowed).toBe(true);
    expect(evaluateAccess(robots, "Any", "/about").allowed).toBe(false);
    expect(evaluateAccess(robots, "Any", "/products/shoe").allowed).toBe(true);
    expect(evaluateAccess(robots, "Any", "/products/shoe.json").allowed).toBe(false);

    const tie = parseRobots("User-agent: *\nDisallow: /products/\nAllow: /products/\n");
    expect(evaluateAccess(tie, "Any", "/products/").allowed).toBe(true);
  });

  it("merges every group that names the agent and ignores comments", () => {
    const robots = parseRobots(
      "﻿User-agent: PerplexityBot # search\nDisallow: /a\n\nUser-agent: perplexitybot\nDisallow: /b\n",
    );
    expect(evaluateAccess(robots, "PerplexityBot", "/a").allowed).toBe(false);
    expect(evaluateAccess(robots, "PerplexityBot", "/b").allowed).toBe(false);
    expect(evaluateAccess(robots, "PerplexityBot", "/c").allowed).toBe(true);
  });
});
