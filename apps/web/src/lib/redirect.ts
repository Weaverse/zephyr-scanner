const CANONICAL_ORIGIN = "https://isyourstoreagentready.com";

/** Hosts that serve this site but should send visitors to the canonical one. */
const REDIRECT_HOSTS = new Set(["zephyr.build", "www.zephyr.build", "www.isyourstoreagentready.com"]);

/** The permanent redirect for a request on a non-canonical host, if any. */
export function canonicalRedirect(url: URL): Response | null {
  if (!REDIRECT_HOSTS.has(url.hostname)) return null;
  return new Response(null, {
    status: 301,
    headers: { Location: `${CANONICAL_ORIGIN}${url.pathname}${url.search}` },
  });
}
