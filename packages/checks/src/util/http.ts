import type { CheckContext, CheckOutcome, UnscoredReason } from "../types.js";

export interface Fetched {
  /** URL as requested. */
  url: string;
  /** URL after redirects were followed (same as `url` when none were). */
  finalUrl: string;
  /** HTTP status, or 0 when the request failed. */
  status: number;
  headers: Headers;
  body: string;
  /** Lower-cased media type without parameters; "" when missing. */
  contentType: string;
  /** Network or timeout error when `status` is 0. */
  error?: string;
}

/** A response that says nothing about the store because the scanner was stopped. */
export interface Block {
  reason: Extract<UnscoredReason, "rate-limited" | "blocked" | "unreachable">;
  url: string;
  status: number;
  challenge?: boolean;
  error?: string;
}

function errorMessage(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === "TimeoutError" || e.name === "AbortError") return "timed out";
    return e.message;
  }
  return String(e);
}

export async function fetchText(
  ctx: Pick<CheckContext, "fetch">,
  url: string,
  init?: RequestInit,
): Promise<Fetched> {
  try {
    const res = await ctx.fetch(url, init);
    const body = await res.text();
    return {
      url,
      finalUrl: res.url || url,
      status: res.status,
      headers: res.headers,
      body,
      contentType: (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase(),
    };
  } catch (e) {
    return {
      url,
      finalUrl: url,
      status: 0,
      headers: new Headers(),
      body: "",
      contentType: "",
      error: errorMessage(e),
    };
  }
}

// Vendor headers set on bot challenge responses (Cloudflare, Vercel, AWS WAF).
const CHALLENGE_HEADERS: Array<[string, RegExp]> = [
  ["cf-mitigated", /challenge/i],
  ["x-vercel-mitigated", /challenge|deny/i],
  ["x-amzn-waf-action", /captcha|challenge/i],
];

// Markers that only appear on challenge or block pages.
const CHALLENGE_BODY: RegExp[] = [
  /<title>\s*Just a moment\.\.\.\s*<\/title>/i, // Cloudflare managed challenge
  /<title>\s*Attention Required! \| Cloudflare\s*<\/title>/i, // Cloudflare block page
  /Vercel Security Checkpoint/i,
  /captcha-delivery\.com/i, // DataDome
  /id=["']px-captcha["']/i, // HUMAN
];

export function isChallenge(f: Pick<Fetched, "headers" | "body">): boolean {
  for (const [name, re] of CHALLENGE_HEADERS) {
    const value = f.headers.get(name);
    if (value && re.test(value)) return true;
  }
  return CHALLENGE_BODY.some((re) => re.test(f.body));
}

function isJson(contentType: string): boolean {
  return contentType === "application/json" || contentType.endsWith("+json");
}

/**
 * Whether a response means the scanner was stopped rather than the store
 * answering. 401/403 with a JSON body is the application's own answer (for
 * example Hydrogen's "Shopify UCP profile unavailable") and is judged as such.
 * Pass `authIsAnswer` for API endpoints where 401/403 means "the route exists".
 */
export function blockOf(f: Fetched, options: { authIsAnswer?: boolean } = {}): Block | null {
  if (f.status === 0) {
    return { reason: "unreachable", url: f.url, status: 0, error: f.error };
  }
  if (f.status === 429 || (f.status === 503 && f.headers.has("retry-after"))) {
    return { reason: "rate-limited", url: f.url, status: f.status };
  }
  if (isChallenge(f)) {
    return { reason: "blocked", url: f.url, status: f.status, challenge: true };
  }
  if ((f.status === 401 || f.status === 403) && !options.authIsAnswer && !isJson(f.contentType)) {
    return { reason: "blocked", url: f.url, status: f.status };
  }
  return null;
}

const LEFT_OUT = "This check is left out of the score.";

export function describeBlock(block: Block): { detail: string; fixHint: string } {
  switch (block.reason) {
    case "rate-limited":
      return {
        detail: `Couldn't check: ${block.url} answered HTTP ${block.status} (too many requests). ${LEFT_OUT}`,
        fixHint:
          "Rescan later. If your store keeps rate-limiting this scanner, AI agents may hit the same limit.",
      };
    case "blocked":
      return {
        detail: block.challenge
          ? `Couldn't check: ${block.url} answered with a bot challenge page (HTTP ${block.status}). ${LEFT_OUT}`
          : `Couldn't check: ${block.url} refused the scanner (HTTP ${block.status}). ${LEFT_OUT}`,
        fixHint:
          "If a firewall or bot protection blocked the scanner, check that it still lets AI agents read your public pages, then rescan.",
      };
    case "unreachable":
      return {
        detail: `Couldn't check: the request for ${block.url} failed (${block.error ?? "network error"}). ${LEFT_OUT}`,
        fixHint: "Rescan later. If it keeps failing, check that the page loads over HTTPS.",
      };
  }
}

/** Result for a check the scanner couldn't evaluate. */
export function unscoredResult(
  reason: UnscoredReason,
  detail: string,
  fixHint?: string,
  evidence?: Record<string, unknown>,
): CheckOutcome {
  return { passed: false, score: 0, unscored: reason, detail, fixHint, evidence };
}

export function blockedResult(block: Block, evidence: Record<string, unknown> = {}): CheckOutcome {
  const { detail, fixHint } = describeBlock(block);
  return unscoredResult(block.reason, detail, fixHint, {
    ...evidence,
    blockedUrl: block.url,
    status: block.status,
  });
}

/** "HTTP 403", plus the store's JSON `error` message when it sent one. */
export function httpStatusText(f: Pick<Fetched, "status" | "body">): string {
  try {
    const parsed = JSON.parse(f.body) as { error?: unknown };
    if (typeof parsed?.error === "string") return `HTTP ${f.status}: ${parsed.error}`;
  } catch {
    // not JSON
  }
  return `HTTP ${f.status}`;
}

/** An HTML document, allowing leading comments such as `<!-- BRAND -->`. */
export function looksLikeHtml(body: string): boolean {
  return /^\s*(?:<!--[\s\S]*?-->\s*)*(?:<!doctype html|<html[\s>])/i.test(body);
}

/**
 * Origin and path up to the cart or checkout segment (or the first segment),
 * so checkout tokens and query strings never reach a public report.
 */
export function redactLocation(location: URL): string {
  const segments = location.pathname.split("/").filter(Boolean);
  const cartAt = segments.findIndex((seg) => /^(?:carts?|checkouts?)$/i.test(seg));
  const kept = segments.slice(0, cartAt >= 0 ? cartAt + 1 : 1);
  if (kept.length === 0) return `${location.origin}/`;
  return `${location.origin}/${kept.join("/")}${kept.length < segments.length ? "/…" : ""}`;
}

/** A Shopify storefront password page (`/password`, with or without a locale prefix). */
export function isPasswordPage(url: string): boolean {
  try {
    return new URL(url).pathname.replace(/\/+$/, "").endsWith("/password");
  } catch {
    return false;
  }
}
