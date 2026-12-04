/** The date part of the result page's scan time, without its UTC clock. */
export function formatScanDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
