export const DEFAULT_TITLE = "Agent Ready | Is your store agent-ready?";
export const DEFAULT_DESCRIPTION =
  "Free commerce-focused agent readiness scanner. Score your Shopify, Hydrogen, or commerce store against 12 checks for AI-agent readiness.";

/** The first candidate of at most `max` characters, or the last one cut to fit. */
export function fitText(max: number, ...candidates: string[]): string {
  const fits = candidates.find((c) => c.length <= max);
  if (fits !== undefined) return fits;
  const last = candidates[candidates.length - 1] ?? "";
  return `${last.slice(0, max - 1)}…`;
}
