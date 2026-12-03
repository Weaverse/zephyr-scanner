import { API_DOCS_URL, DISCOVERY_PATHS, OPENAPI_MEDIA_TYPE } from "@agent-ready/discovery";
import { NodeHtmlMarkdown } from "node-html-markdown";

/**
 * Link header on every HTML page (RFC 8288), with registered relation types
 * only (IANA Link Relations): the API catalog (RFC 9727), the API's OpenAPI
 * description and docs (RFC 8631), and the sitemap and llms.txt, which
 * describe the site. "sitemap" and "llms" aren't registered relations, so
 * those two use describedby with their media type.
 */
export const LINK_HEADER = [
  `<${DISCOVERY_PATHS.apiCatalog}>; rel="api-catalog"; type="application/linkset+json"`,
  `<${DISCOVERY_PATHS.openApi}>; rel="service-desc"; type="${OPENAPI_MEDIA_TYPE}"`,
  `<${API_DOCS_URL}>; rel="service-doc"; type="text/html"`,
  `<${DISCOVERY_PATHS.sitemap}>; rel="describedby"; type="application/xml"`,
  `<${DISCOVERY_PATHS.llmsTxt}>; rel="describedby"; type="text/plain"`,
].join(", ");

/**
 * Whether `Accept` asks for Markdown over HTML: text/markdown listed with a
 * quality at least as high as text/html's (RFC 9110 §12.5.1). Browsers don't
 * list text/markdown, so they keep getting HTML.
 */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  let markdown = 0;
  let html = -1;
  for (const range of accept.split(",")) {
    const [type = "", ...params] = range.split(";").map((s) => s.trim().toLowerCase());
    const q = params.find((p) => p.startsWith("q="));
    const quality = q === undefined ? 1 : Number(q.slice(2));
    if (!Number.isFinite(quality)) continue;
    if (type === "text/markdown") markdown = Math.max(markdown, quality);
    if (type === "text/html") html = Math.max(html, quality);
  }
  return markdown > 0 && markdown >= html;
}

const toMarkdown = new NodeHtmlMarkdown({
  // Interactive controls and decoration aren't content: scan and share
  // buttons, forms, icons and the scripts that hydrate them.
  ignore: ["script", "style", "noscript", "template", "svg", "form", "button", "input", "select", "textarea", "astro-island"],
  maxConsecutiveNewlines: 2,
});

function firstMatch(html: string, re: RegExp): string {
  return re.exec(html)?.[1] ?? "";
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Decodes the entities Astro writes in text and attributes. */
function decode(text: string): string {
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      const key = name.toLowerCase();
      if (!key.startsWith("#")) return NAMED_ENTITIES[key] ?? entity;
      const code = key[1] === "x" ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
    })
    .trim();
}

/**
 * A Markdown version of a rendered page: its <main> content, with the
 * page's title, description and canonical URL in YAML front matter.
 */
export function pageToMarkdown(html: string, url: URL): string {
  const title = decode(firstMatch(html, /<title>([\s\S]*?)<\/title>/i));
  const description = decode(firstMatch(html, /<meta name="description" content="([^"]*)"/i));
  const canonical = firstMatch(html, /<link rel="canonical" href="([^"]*)"/i) || `${url.origin}${url.pathname}`;
  const main = firstMatch(html, /<main[^>]*>([\s\S]*)<\/main>/i) || html;
  const front = [`title: ${JSON.stringify(title)}`, `description: ${JSON.stringify(description)}`, `url: ${canonical}`];
  return `---\n${front.join("\n")}\n---\n\n${toMarkdown.translate(main).trim()}\n`;
}

function appendVary(headers: Headers, value: string): void {
  const current = headers.get("Vary");
  if (!current) headers.set("Vary", value);
  else if (!current.split(",").some((v) => v.trim().toLowerCase() === value.toLowerCase())) {
    headers.set("Vary", `${current}, ${value}`);
  }
}

/**
 * What every HTML page answers with: the Link header and `Vary: Accept`, and
 * a Markdown version of the page when the request prefers text/markdown.
 * Other responses (JSON, XML, images) pass through unchanged.
 */
export async function withAgentSupport(request: Request, response: Response): Promise<Response> {
  if (!(response.headers.get("Content-Type") ?? "").includes("text/html")) return response;
  const headers = new Headers(response.headers);
  headers.set("Link", LINK_HEADER);
  appendVary(headers, "Accept");

  const wantsMarkdown =
    (request.method === "GET" || request.method === "HEAD") && prefersMarkdown(request.headers.get("Accept"));
  if (!wantsMarkdown) {
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  const markdown = pageToMarkdown(await response.text(), new URL(request.url));
  headers.set("Content-Type", "text/markdown; charset=utf-8");
  headers.delete("Content-Length");
  return new Response(request.method === "HEAD" ? null : markdown, { status: response.status, headers });
}

/**
 * A discovery document (JSON or Markdown) with its media type, open CORS and
 * an hour of caching. `specificType` is returned instead when the client asks
 * for it in Accept (for example application/ai-catalog+json); `type` stays the
 * default because some consumers only accept the generic one.
 */
export function documentResponse(
  request: Request,
  body: string,
  type: string,
  specificType?: string,
): Response {
  const accept = request.headers.get("Accept") ?? "";
  const contentType = specificType && accept.includes(specificType.split(";")[0] as string) ? specificType : type;
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {
      "Content-Type": contentType,
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
      ...(specificType ? { Vary: "Accept" } : {}),
    },
  });
}
