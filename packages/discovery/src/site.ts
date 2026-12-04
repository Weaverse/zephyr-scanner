/** Public origins and URLs shared by the website and the API. */
export const SITE_ORIGIN = "https://isyourstoreagentready.com";
export const API_ORIGIN = "https://api.isyourstoreagentready.com";
export const MCP_ENDPOINT = `${API_ORIGIN}/mcp`;
export const REPOSITORY_URL = "https://github.com/Weaverse/isyourstoreagentready";
export const API_DOCS_URL = `${REPOSITORY_URL}/blob/main/docs/api.md`;
/** Bump together for the API's per-scan PNG objects and the site's social image URLs. */
export const OG_IMAGE_VERSION = "shoreline-1";

/** Where the website serves each discovery document (paths on SITE_ORIGIN). */
export const DISCOVERY_PATHS = {
  apiCatalog: "/.well-known/api-catalog",
  openApi: "/openapi.json",
  serverCard: "/.well-known/mcp/server-card.json",
  agentSkillsIndex: "/.well-known/agent-skills/index.json",
  ard: "/.well-known/ard.json",
  aiCatalog: "/.well-known/ai-catalog.json",
  llmsTxt: "/llms.txt",
  sitemap: "/sitemap.xml",
} as const;

/**
 * Limits on fresh scans. apps/api/src/rate-limit.ts enforces them for
 * GET /scan and the MCP scan_store tool; the docs and tool text quote them.
 */
export const SCAN_LIMITS = {
  perIpPerHour: 10,
  perStoreSeconds: 5 * 60,
} as const;

/** The result page for a store on the website. */
export function resultPageUrl(domain: string): string {
  return `${SITE_ORIGIN}/scan/${domain}`;
}
