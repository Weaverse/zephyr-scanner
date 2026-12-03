/**
 * Minimal robots.txt evaluation following RFC 9309: groups are selected by
 * case-insensitive product token (falling back to `*`), matching groups are
 * merged, and the longest matching Allow/Disallow pattern wins, with Allow
 * winning a tie. Patterns support `*` and a trailing `$`.
 */
export interface RobotsRule {
  allow: boolean;
  pattern: string;
}

export interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
}

export interface ParsedRobots {
  groups: RobotsGroup[];
  sitemaps: string[];
  /** Other `field: value` lines (for example Content-Signal), lower-cased field names. */
  other: Array<{ field: string; value: string }>;
}

export function parseRobots(text: string): ParsedRobots {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  const other: ParsedRobots["other"] = [];
  let current: RobotsGroup | null = null;
  let collectingAgents = false;

  for (const rawLine of text.replace(/^﻿/, "").split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (field === "user-agent") {
      if (!current || !collectingAgents) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      collectingAgents = true;
      continue;
    }
    if (field === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    collectingAgents = false;
    if (field === "allow" || field === "disallow") {
      if (current && value) current.rules.push({ allow: field === "allow", pattern: value });
      continue;
    }
    other.push({ field, value });
  }
  return { groups, sitemaps, other };
}

function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}${anchored ? "$" : ""}`).test(path);
}

export interface AccessResult {
  allowed: boolean;
  /** The User-agent line that decided it: the agent's own token, "*", or null when no group applies. */
  group: string | null;
  /** The rule that decided it, when one matched. */
  rule?: RobotsRule;
}

export function evaluateAccess(robots: ParsedRobots, agent: string, path: string): AccessResult {
  const token = agent.toLowerCase();
  let groups = robots.groups.filter((g) => g.agents.includes(token));
  let group: string | null = token;
  if (groups.length === 0) {
    groups = robots.groups.filter((g) => g.agents.includes("*"));
    group = groups.length > 0 ? "*" : null;
  }

  let best: RobotsRule | undefined;
  for (const g of groups) {
    for (const rule of g.rules) {
      if (!patternMatches(rule.pattern, path)) continue;
      if (
        !best ||
        rule.pattern.length > best.pattern.length ||
        (rule.pattern.length === best.pattern.length && rule.allow && !best.allow)
      ) {
        best = rule;
      }
    }
  }
  return { allowed: best ? best.allow : true, group, rule: best };
}
