import { describe, expect, it } from "vitest";
import { parseStoreHost } from "../src/target.js";

describe("parseStoreHost", () => {
  it.each([
    ["allbirds.com", "allbirds.com"],
    ["https://www.Allbirds.com/products/x?y=1", "www.allbirds.com"],
    ["http://kith.com", "kith.com"],
    ["forward-shopify-hydrogen.vercel.app", "forward-shopify-hydrogen.vercel.app"],
    ["bücher.de", "xn--bcher-kva.de"],
  ])("accepts %s", (input, host) => {
    expect(parseStoreHost(input)).toBe(host);
  });

  it.each([
    "allbirds.com&quot",
    'yourstore.com"&gt',
    "isyourstoreagentready.com&quot;",
    "null",
    "",
    "localhost",
    "192.168.0.1",
    "example.com",
    "shop.test",
    "shop.com:8443",
    "user@shop.com",
    "-shop.com",
  ])("rejects %s", (input) => {
    expect(parseStoreHost(input)).toBeNull();
  });
});
