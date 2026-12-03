// Reserved names that can never be a store (RFC 2606 and RFC 6761), plus
// common internal suffixes.
const RESERVED_TLDS = new Set(["example", "invalid", "localhost", "test", "local", "internal", "home", "lan", "onion"]);
const RESERVED_DOMAINS = new Set(["example.com", "example.net", "example.org"]);
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * The public hostname a scan target refers to, or null when the input is not
 * a plausible store domain (junk such as `allbirds.com&quot`, IP addresses,
 * single labels, ports, credentials or reserved names). Accepts a bare domain
 * or a URL; only the hostname is kept.
 */
export function parseStoreHost(raw: string | null | undefined): string | null {
  const input = (raw ?? "").trim().toLowerCase();
  if (!input || input.length > 300) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;

  const host = url.hostname.replace(/\.$/, "");
  if (host.length > 253) return null;
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL_RE.test(l))) return null;
  const tld = labels[labels.length - 1]!;
  if (!TLD_RE.test(tld) || RESERVED_TLDS.has(tld)) return null;
  if (RESERVED_DOMAINS.has(labels.slice(-2).join("."))) return null;
  return host;
}
