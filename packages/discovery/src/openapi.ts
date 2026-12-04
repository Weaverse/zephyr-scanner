import { LEADERBOARD_CATEGORIES, LEADERBOARD_PERIODS } from "./mcp.js";
import { API_DOCS_URL, API_ORIGIN, SCAN_LIMITS } from "./site.js";

export const OPENAPI_MEDIA_TYPE = "application/vnd.oai.openapi+json;version=3.1";

const json = (schema: Record<string, unknown>) => ({ "application/json": { schema } });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const errorResponse = (description: string) => ({ description, content: json(ref("Error")) });

const domainParam = {
  name: "domain",
  in: "path",
  required: true,
  description: "The store's domain, such as allbirds.com.",
  schema: { type: "string" },
};

const imageResponses = (type: "image/svg+xml" | "image/png", description: string) => ({
  "200": { description, content: { [type]: { schema: { type: "string", format: "binary" } } } },
  "404": errorResponse("The store has no complete scan."),
});

/**
 * OpenAPI 3.1 description of the public API at api.isyourstoreagentready.com.
 * docs/api.md is the contract; apps/api/test/openapi.test.ts checks that every
 * operation here is routed by the API and every API route is described.
 */
export const OPENAPI_DOCUMENT = {
  openapi: "3.1.0",
  info: {
    title: "Agent Ready API",
    version: "1.0.0",
    summary: "Scores online stores for AI shopping agent readiness.",
    description:
      "Read stored Agent Ready scans, run new ones, get badges and share images, and read the leaderboard. No sign-in.",
    license: { name: "MIT", identifier: "MIT" },
  },
  externalDocs: { description: "API contract", url: API_DOCS_URL },
  servers: [{ url: API_ORIGIN }],
  paths: {
    "/": {
      get: {
        operationId: "getServiceInfo",
        summary: "Service info",
        responses: { "200": { description: "Name, version and endpoints.", content: json(ref("ServiceInfo")) } },
      },
    },
    "/scan": {
      get: {
        operationId: "scanStore",
        summary: "Get a scan from the last hour, or run a new one",
        description: `Fresh scans are limited to ${SCAN_LIMITS.perIpPerHour} per IP address per hour and one per store every ${SCAN_LIMITS.perStoreSeconds / 60} minutes. Scans served from the cache don't count.`,
        parameters: [
          {
            name: "url",
            in: "query",
            required: true,
            description: "The store's domain or a URL on it. Only the hostname is used.",
            schema: { type: "string" },
          },
          {
            name: "fresh",
            in: "query",
            required: false,
            description: "Skip the one-hour cache and run a new scan.",
            schema: { type: "boolean", default: false },
          },
        ],
        responses: {
          "200": { description: "The scan.", content: json(ref("Scan")) },
          "400": errorResponse("The url is missing or isn't a plausible store hostname."),
          "429": {
            description: "Rate-limited. Wait retryAfter seconds.",
            headers: { "Retry-After": { schema: { type: "integer" } } },
            content: json(ref("RateLimitError")),
          },
        },
      },
    },
    "/scan/latest/{domain}": {
      get: {
        operationId: "getLatestScan",
        summary: "Get a store's latest stored scan",
        description: "Returns the latest visible, complete scan of any methodology, or a cached scan from the last hour if none exists. Never runs a scan.",
        parameters: [domainParam],
        responses: {
          "200": { description: "The latest scan.", content: json(ref("Scan")) },
          "400": errorResponse("Not a plausible store hostname."),
          "404": errorResponse("No stored result available."),
        },
      },
    },
    "/scan/{id}": {
      get: {
        operationId: "getScanById",
        summary: "Get a scan by its ID",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": { description: "The scan.", content: json(ref("Scan")) },
          "404": errorResponse("No scan with this ID in the last week."),
        },
      },
    },
    "/badge/{domain}.svg": {
      get: {
        operationId: "getBadge",
        summary: "Get a store's badge",
        parameters: [domainParam],
        responses: imageResponses("image/svg+xml", "The badge with the store's grade and score."),
      },
    },
    "/og/{domain}.png": {
      get: {
        operationId: "getShareImagePng",
        summary: "Get a store's share image as PNG",
        parameters: [domainParam],
        responses: imageResponses("image/png", "A 1200 by 630 share image."),
      },
    },
    "/og/{domain}.svg": {
      get: {
        operationId: "getShareImageSvg",
        summary: "Get a store's share image as SVG",
        parameters: [domainParam],
        responses: imageResponses("image/svg+xml", "A 1200 by 630 share image."),
      },
    },
    "/leaderboard": {
      get: {
        operationId: "getLeaderboard",
        summary: "List stores ranked by score",
        description: "Each domain's latest visible, complete scan in the selected period, from 2026-12-03T09:42:00.000Z onward (the start of scoring v2). The cutoff also applies to all-time and category rankings.",
        parameters: [
          {
            name: "period",
            in: "query",
            required: false,
            schema: { type: "string", enum: [...LEADERBOARD_PERIODS], default: "30d" },
          },
          {
            name: "category",
            in: "query",
            required: false,
            description: "Rank by one category. Omit for the overall score.",
            schema: { type: "string", enum: [...LEADERBOARD_CATEGORIES] },
          },
          {
            name: "limit",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 1, maximum: 100, default: 50 },
          },
        ],
        responses: { "200": { description: "Ranked stores.", content: json(ref("Leaderboard")) } },
      },
    },
    "/leaderboard/og.png": {
      get: {
        operationId: "getLeaderboardImagePng",
        summary: "Get the leaderboard share image as PNG",
        responses: { "200": { description: "A 1200 by 630 image.", content: { "image/png": { schema: { type: "string", format: "binary" } } } } },
      },
    },
    "/leaderboard/og.svg": {
      get: {
        operationId: "getLeaderboardImageSvg",
        summary: "Get the leaderboard share image as SVG",
        responses: { "200": { description: "A 1200 by 630 image.", content: { "image/svg+xml": { schema: { type: "string" } } } } },
      },
    },
    "/subscribe": {
      post: {
        operationId: "subscribe",
        summary: "Get an email when a store's score changes",
        requestBody: {
          required: true,
          content: json({
            type: "object",
            required: ["email", "domain"],
            properties: { email: { type: "string", format: "email" }, domain: { type: "string" } },
          }),
        },
        responses: {
          "200": {
            description: "Subscribed.",
            content: json({
              type: "object",
              required: ["ok", "email", "domain"],
              properties: { ok: { const: true }, email: { type: "string" }, domain: { type: "string" } },
            }),
          },
          "400": errorResponse("Invalid email or domain."),
          "502": errorResponse("The mailing list service is unavailable."),
        },
      },
    },
    "/mcp": {
      post: {
        operationId: "mcp",
        summary: "MCP server (Streamable HTTP)",
        description:
          "One JSON-RPC message per request, answered as JSON. Tools: get_store_result, scan_store and get_leaderboard. scan_store has the same limits as /scan. Protocol versions 2026-07-28, 2025-11-25, 2025-06-18 and 2025-03-26.",
        requestBody: { required: true, content: json({ type: "object" }) },
        responses: {
          "200": { description: "A JSON-RPC response.", content: json({ type: "object" }) },
          "202": { description: "A notification was accepted." },
          "400": { description: "Not a valid JSON-RPC message, a header mismatch or an unsupported protocol version.", content: json({ type: "object" }) },
          "404": { description: "Unknown method (protocol version 2026-07-28).", content: json({ type: "object" }) },
        },
      },
      get: {
        operationId: "mcpStream",
        summary: "Not supported: the server doesn't open event streams",
        responses: { "405": { description: "Use POST." } },
      },
    },
  },
  components: {
    schemas: {
      Error: { type: "object", required: ["error"], properties: { error: { type: "string" } } },
      RateLimitError: {
        type: "object",
        required: ["error", "retryAfter"],
        properties: {
          error: { type: "string", enum: ["rate limit exceeded", "scan rate-limited for this URL"] },
          retryAfter: { type: "integer", description: "Seconds to wait." },
        },
      },
      ServiceInfo: {
        type: "object",
        properties: {
          name: { type: "string" },
          version: { type: "string" },
          description: { type: "string" },
          endpoints: { type: "array", items: { type: "string" } },
          docs: { type: "string", format: "uri" },
        },
      },
      Scan: {
        type: "object",
        required: ["target", "scannedAt", "meta", "score", "results"],
        properties: {
          id: { type: "string" },
          target: { type: "string", format: "uri" },
          scannedAt: { type: "string", format: "date-time" },
          meta: ref("ScanMeta"),
          score: ref("Score"),
          results: { type: "array", items: ref("CheckResult") },
        },
      },
      ScanMeta: {
        type: "object",
        required: ["apiVersion", "checksCovered", "checksTotal", "limitedCoverage", "cached", "durationMs"],
        properties: {
          apiVersion: { type: "string" },
          methodology: { type: "string", description: "Scoring methodology, such as v2. Absent on scans from before Dec 2026." },
          checksCovered: { type: "integer" },
          checksTotal: { type: "integer" },
          limitedCoverage: { type: "boolean" },
          cached: { type: "boolean" },
          durationMs: { type: "integer" },
          disclaimer: { type: "string" },
        },
      },
      Score: {
        type: "object",
        required: ["overall", "grade", "passed", "total", "categories"],
        properties: {
          overall: { type: "integer", minimum: 0, maximum: 100 },
          grade: { type: "string", enum: ["A", "B", "C", "D", "F"] },
          passed: { type: "integer" },
          total: { type: "integer", description: "Scored checks." },
          unscored: { type: "integer", description: "Checks left out of the score." },
          incomplete: { type: "boolean" },
          categories: { type: "array", items: ref("CategoryScore") },
        },
      },
      CategoryScore: {
        type: "object",
        required: ["category", "score", "passed", "total"],
        properties: {
          category: { type: "string", enum: [...LEADERBOARD_CATEGORIES] },
          score: { type: "integer" },
          passed: { type: "integer" },
          total: { type: "integer" },
          unscored: { type: "integer" },
        },
      },
      CheckResult: {
        type: "object",
        required: ["id", "name", "category", "severity", "passed", "score", "detail", "durationMs"],
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          category: { type: "string", enum: [...LEADERBOARD_CATEGORIES] },
          severity: { type: "string", enum: ["critical", "important", "nice-to-have", "info"] },
          passed: { type: "boolean" },
          score: { type: "integer", minimum: 0, maximum: 100 },
          detail: { type: "string" },
          evidence: { type: "object" },
          fixHint: { type: ["string", "null"] },
          unscored: {
            type: "string",
            description:
              "Set when the scanner couldn't evaluate the check, which is then left out of the score: rate-limited, blocked, unreachable, no-sample, runtime-only or error.",
          },
          durationMs: { type: "integer" },
        },
      },
      Leaderboard: {
        type: "object",
        required: ["period", "category", "entries"],
        properties: {
          period: { type: "string", enum: [...LEADERBOARD_PERIODS] },
          category: { type: ["string", "null"] },
          entries: { type: "array", items: ref("LeaderboardEntry") },
        },
      },
      LeaderboardEntry: {
        type: "object",
        required: ["rank", "domain", "score", "grade", "scannedAt"],
        properties: {
          rank: { type: "integer" },
          domain: { type: "string" },
          score: { type: "integer" },
          grade: { type: "string", enum: ["A", "B", "C", "D", "F"] },
          scannedAt: { type: "string", format: "date-time" },
        },
      },
    },
  },
} as const;
