import { OPENAPI_MEDIA_TYPE } from "./openapi.js";
import { SERVER_CARD_MEDIA_TYPE } from "./server-card.js";
import { API_DOCS_URL, API_ORIGIN, DISCOVERY_PATHS, MCP_ENDPOINT, SITE_ORIGIN } from "./site.js";

export const API_CATALOG_PROFILE = "https://www.rfc-editor.org/info/rfc9727";
export const API_CATALOG_MEDIA_TYPE = `application/linkset+json; profile="${API_CATALOG_PROFILE}"`;

/**
 * RFC 9727 API catalog (an RFC 9264 linkset) served at /.well-known/api-catalog:
 * the HTTP API and its MCP server, each with its description and documentation.
 */
export const API_CATALOG = {
  linkset: [
    {
      anchor: API_ORIGIN,
      "service-desc": [{ href: `${SITE_ORIGIN}${DISCOVERY_PATHS.openApi}`, type: OPENAPI_MEDIA_TYPE }],
      "service-doc": [{ href: API_DOCS_URL, type: "text/html" }],
    },
    {
      anchor: MCP_ENDPOINT,
      "service-desc": [{ href: `${SITE_ORIGIN}${DISCOVERY_PATHS.serverCard}`, type: SERVER_CARD_MEDIA_TYPE }],
      "service-doc": [{ href: API_DOCS_URL, type: "text/html" }],
    },
  ],
} as const;
