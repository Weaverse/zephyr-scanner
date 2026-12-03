import { MCP_TOOLS } from "./mcp.js";
import { OPENAPI_MEDIA_TYPE } from "./openapi.js";
import { SERVER_CARD_MEDIA_TYPE } from "./server-card.js";
import { CHECK_STORE_SKILL } from "./skills.js";
import { DISCOVERY_PATHS, SITE_ORIGIN } from "./site.js";

export const AI_CATALOG_MEDIA_TYPE = "application/ai-catalog+json";

const HOST = new URL(SITE_ORIGIN).host;
const url = (path: string) => `${SITE_ORIGIN}${path}`;

/**
 * AI Catalog (Agent-Card/ai-catalog v0.9) served at /.well-known/ai-catalog.json,
 * with the ARD v0.91 discovery terms (representativeQueries, capabilities).
 */
export const AI_CATALOG = {
  specVersion: "0.9",
  host: {
    displayName: "Agent Ready",
    identifier: HOST,
    documentationUrl: url(DISCOVERY_PATHS.llmsTxt),
  },
  entries: [
    {
      identifier: `urn:air:${HOST}:scanner:mcp`,
      displayName: "Agent Ready MCP server",
      type: SERVER_CARD_MEDIA_TYPE,
      url: url(DISCOVERY_PATHS.serverCard),
      description: "Read a store's latest agent readiness result, run a scan and list the leaderboard.",
      capabilities: MCP_TOOLS.map((t) => t.name),
      representativeQueries: [
        "is my Shopify store ready for AI shopping agents",
        "scan allbirds.com for agent readiness",
        "which stores score best for AI agents",
      ],
    },
    {
      identifier: `urn:air:${HOST}:${CHECK_STORE_SKILL.name}:skill`,
      displayName: "Check a store's agent readiness",
      type: "application/agent-skills+md",
      url: url(CHECK_STORE_SKILL.path),
      description: CHECK_STORE_SKILL.description,
      representativeQueries: [
        "check how ready an online store is for AI agents",
        "what should my store fix for AI shopping agents",
      ],
    },
    {
      identifier: `urn:air:${HOST}:api:openapi`,
      displayName: "Agent Ready API",
      type: OPENAPI_MEDIA_TYPE,
      url: url(DISCOVERY_PATHS.openApi),
      description: "OpenAPI description of the public API for scans, badges and the leaderboard.",
      representativeQueries: [
        "get the agent readiness score of a store by API",
        "embed an agent readiness badge for my store",
      ],
    },
    {
      identifier: `urn:air:${HOST}:api-catalog:linkset`,
      displayName: "API catalog",
      type: "application/linkset+json",
      url: url(DISCOVERY_PATHS.apiCatalog),
      description: "The APIs Agent Ready publishes, with their descriptions and documentation.",
      representativeQueries: [
        "list the APIs of isyourstoreagentready.com",
        "find the Agent Ready API description",
      ],
    },
    {
      identifier: `urn:air:${HOST}:llms-txt:docs`,
      displayName: "llms.txt",
      type: "text/plain",
      url: url(DISCOVERY_PATHS.llmsTxt),
      description: "A plain-text overview of the site and its API for language models.",
      representativeQueries: [
        "what does Agent Ready check",
        "how does isyourstoreagentready.com score a store",
      ],
    },
  ],
} as const;
