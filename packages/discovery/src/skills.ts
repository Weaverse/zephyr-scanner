import { MCP_TOOLS } from "./mcp.js";
import { API_ORIGIN, DISCOVERY_PATHS, MCP_ENDPOINT, SCAN_LIMITS, SITE_ORIGIN } from "./site.js";

export const AGENT_SKILLS_SCHEMA = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";

const toolNames = MCP_TOOLS.map((t) => t.name);
const [resultTool, scanTool, leaderboardTool] = toolNames;

const NAME = "check-store-agent-readiness";
const DESCRIPTION =
  "Check how ready an online store is for AI shopping agents with Agent Ready. Use it to read a store's latest score and fixes, run a new scan, or list the leaderboard, through the Agent Ready MCP server or its public HTTP API.";

/** The skill's SKILL.md, served byte for byte at `path` (its digest is over these bytes). */
export const CHECK_STORE_SKILL = {
  name: NAME,
  description: DESCRIPTION,
  path: `/.well-known/agent-skills/${NAME}/SKILL.md`,
  markdown: `---
name: ${NAME}
description: ${DESCRIPTION}
---

# Check a store's agent readiness

Agent Ready (${SITE_ORIGIN}) scores how ready an online store is for AI shopping agents, from 0 to 100 with a grade from A to F, and gives a fix for every failed check. It checks what agents use to find products and hand a cart to checkout, such as the UCP profile, cart permalinks, product structured data and robots.txt rules for AI agents.

## Use the MCP server

Connect to ${MCP_ENDPOINT} (Streamable HTTP, no sign-in). It has three tools:

- \`${resultTool}\` with \`domain\`: the latest stored result. It never runs a scan.
- \`${scanTool}\` with \`domain\` and optionally \`fresh: true\`: a scan from the last hour, or a new one.
- \`${leaderboardTool}\` with optional \`period\`, \`category\` and \`limit\`: stores ranked by score.

## Or call the HTTP API

- \`GET ${API_ORIGIN}/scan/latest/{domain}\`: the latest stored result, or 404 if the store was never scanned.
- \`GET ${API_ORIGIN}/scan?url={domain}\`: a scan from the last hour, or a new one. Add \`&fresh=true\` to run a new one.
- \`GET ${API_ORIGIN}/leaderboard\`: stores ranked by score.

The OpenAPI description is at ${SITE_ORIGIN}${DISCOVERY_PATHS.openApi}.

## Steps

1. Read the latest result first. Scan only when the store has no result or the user asks for a new scan.
2. Report the score and grade, then the failed checks with their fixes, most important first: critical, then important, then nice-to-have.
3. A check marked as not checked was left out of the score, for example because the store rate-limited the scanner. Say so instead of calling it a failure.
4. Link to the full result at ${SITE_ORIGIN}/scan/{domain}.

## Limits

New scans are limited to ${SCAN_LIMITS.perIpPerHour} per hour per IP address and one per store every ${SCAN_LIMITS.perStoreSeconds / 60} minutes. A limited request gets HTTP 429, or an MCP tool error, with \`retryAfter\` in seconds. Wait that long before you try again.
`,
} as const;

/** `sha256:{hex}` of the UTF-8 bytes of `text` (Agent Skills Discovery v0.2.0 digest). */
export async function sha256Digest(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return `sha256:${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** The Agent Skills Discovery v0.2.0 index served at /.well-known/agent-skills/index.json. */
export async function agentSkillsIndex() {
  return {
    $schema: AGENT_SKILLS_SCHEMA,
    skills: [
      {
        name: CHECK_STORE_SKILL.name,
        type: "skill-md",
        description: CHECK_STORE_SKILL.description,
        url: CHECK_STORE_SKILL.path,
        digest: await sha256Digest(CHECK_STORE_SKILL.markdown),
      },
    ],
  };
}
