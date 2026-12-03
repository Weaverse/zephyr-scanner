import { MCP_SERVER_INFO, SUPPORTED_PROTOCOL_VERSIONS } from "./mcp.js";
import { MCP_ENDPOINT, REPOSITORY_URL, SITE_ORIGIN } from "./site.js";

export const SERVER_CARD_SCHEMA = "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
export const SERVER_CARD_MEDIA_TYPE = "application/mcp-server-card+json";

/**
 * MCP Server Card (SEP-2127; wire format in modelcontextprotocol/
 * experimental-ext-server-card, schema.ts): identity and the remote endpoint,
 * no tools. The website serves it at /.well-known/mcp/server-card.json.
 */
export const MCP_SERVER_CARD = {
  $schema: SERVER_CARD_SCHEMA,
  name: "com.isyourstoreagentready/agent-ready",
  version: MCP_SERVER_INFO.version,
  title: MCP_SERVER_INFO.title,
  description: "Read and run Agent Ready scans that score online stores for AI shopping agents.",
  websiteUrl: SITE_ORIGIN,
  repository: { url: REPOSITORY_URL, source: "github", subfolder: "apps/api" },
  remotes: [
    {
      type: "streamable-http",
      url: MCP_ENDPOINT,
      supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    },
  ],
} as const;
