import { describe, expect, it } from "vitest";
import { canonicalRedirect } from "../src/lib/redirect";

describe("canonicalRedirect", () => {
  it.each(["https://zephyr.build", "https://www.zephyr.build", "https://www.isyourstoreagentready.com"])(
    "sends %s to isyourstoreagentready.com with a 301, keeping path and query",
    (origin) => {
      const res = canonicalRedirect(new URL(`${origin}/scan/allbirds.com?x=1`));
      expect(res?.status).toBe(301);
      expect(res?.headers.get("location")).toBe("https://isyourstoreagentready.com/scan/allbirds.com?x=1");
    },
  );

  it("leaves the canonical host and preview deployments alone", () => {
    expect(canonicalRedirect(new URL("https://isyourstoreagentready.com/"))).toBeNull();
    expect(canonicalRedirect(new URL("https://abc123.zephyr-scanner.pages.dev/"))).toBeNull();
  });
});
