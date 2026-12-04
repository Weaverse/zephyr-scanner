import { SCAN_LIMITS } from "./site.js";

/** The MCP server's identity (MCP `Implementation`), shared by the API and its server card. */
export const MCP_SERVER_INFO = {
  name: "agent-ready",
  title: "Agent Ready",
  version: "1.0.0",
} as const;

/**
 * Protocol versions the API's /mcp endpoint speaks. Modern versions carry the
 * version in each request's `_meta` and have no initialize handshake; legacy
 * versions start with `initialize` (MCP 2026-07-28, "Versioning").
 */
export const MODERN_PROTOCOL_VERSIONS = ["2026-07-28"] as const;
export const LEGACY_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = [
  ...MODERN_PROTOCOL_VERSIONS,
  ...LEGACY_PROTOCOL_VERSIONS,
];

export const LEADERBOARD_PERIODS = ["7d", "30d", "all"] as const;
export const LEADERBOARD_CATEGORIES = [
  "commerce",
  "product-data",
  "checkout",
  "discoverability",
  "content",
] as const;

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint: boolean;
  };
}

const domainInput = {
  type: "string",
  description: "The store's domain, such as allbirds.com. A full URL works too; only its hostname is used.",
  minLength: 1,
  maxLength: 2048,
};

/** The tools on the API's MCP server, in the order tools/list returns them. */
export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "get_store_result",
    title: "Get a store's latest result",
    description:
      "Read the latest Agent Ready result for an online store: its 0 to 100 score, grade, scan date and each check with its fix. It never runs a scan; use scan_store when a store has no result.",
    inputSchema: {
      type: "object",
      properties: { domain: domainInput },
      required: ["domain"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "scan_store",
    title: "Scan a store",
    description: `Scan an online store for AI shopping agent readiness and return its score, grade and each check with its fix. A scan from the last hour is returned unless fresh is true. New scans are limited to ${SCAN_LIMITS.perIpPerHour} per hour per IP address and one per store every ${SCAN_LIMITS.perStoreSeconds / 60} minutes, the same limits as the website.`,
    inputSchema: {
      type: "object",
      properties: {
        domain: domainInput,
        fresh: {
          type: "boolean",
          description: "Run a new scan instead of returning one from the last hour.",
          default: false,
        },
      },
      required: ["domain"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: "get_leaderboard",
    title: "Get the leaderboard",
    description: "List stores ranked by their latest complete scan since scoring v2 began. Rescans run in small batches between 02:00 and 05:00 UTC.",
    inputSchema: {
      type: "object",
      properties: {
        period: {
          type: "string",
          enum: [...LEADERBOARD_PERIODS],
          default: "30d",
          description: "Use the last 7 or 30 days, or all eligible scans since scoring v2 began.",
        },
        category: {
          type: "string",
          enum: [...LEADERBOARD_CATEGORIES],
          description: "Rank by one category instead of the overall score.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          default: 50,
          description: "How many stores to return, from 1 to 100.",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];
