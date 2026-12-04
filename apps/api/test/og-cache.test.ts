import { expect, it } from "vitest";
import type { Env } from "../src/env.js";
import { readOgPng, writeOgPng } from "../src/storage.js";

it("ignores a PNG stored by the old renderer and reuses the new one for the same scan", async () => {
  let legacy = new Uint8Array([1]);
  let current = new Uint8Array([2]);
  let objects = new Map([["og/scan1.png", legacy]]);
  let env = {
    REPORTS: {
      async get(key: string) {
        let bytes = objects.get(key);
        return bytes ? { arrayBuffer: async () => bytes.buffer } : null;
      },
      async put(key: string, bytes: Uint8Array) {
        objects.set(key, bytes);
      },
    },
  } as unknown as Env;
  expect(await readOgPng(env, "scan1")).toBeNull();
  await writeOgPng(env, "scan1", current);
  expect(await readOgPng(env, "scan1")).toEqual(current.buffer);
  expect(await readOgPng(env, "scan2")).toBeNull();
  expect(objects.get("og/scan1.png")).toEqual(legacy);
});
