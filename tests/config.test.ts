import { expect, test } from "bun:test";
import { ConfigSchema } from "../src/config.ts";

test("bind hosts produce usable origins", () => {
  expect(ConfigSchema.parse({ NESTAIL_HOST: "::1" }).origin).toBe(
    "http://[::1]:4096",
  );
  expect(ConfigSchema.safeParse({ NESTAIL_HOST: "256.0.0.1" }).success).toBe(
    false,
  );
});

test("public origins cannot silently discard URL components", () => {
  const origin = "https://example.com:8443";
  expect(ConfigSchema.parse({ NESTAIL_ORIGIN: origin + "/" }).origin).toBe(
    origin,
  );
  for (const suffix of ["/nestail", "?view=1", "#section"]) {
    expect(
      ConfigSchema.safeParse({ NESTAIL_ORIGIN: origin + suffix }).success,
    ).toBe(false);
  }
});

test("grant and session expiry must fit in a safe integer", () => {
  const ttl = String(Number.MAX_SAFE_INTEGER);
  expect(
    ConfigSchema.safeParse({ NESTAIL_GRANT_TTL_SECONDS: ttl }).success,
  ).toBe(false);
  expect(
    ConfigSchema.safeParse({ NESTAIL_SESSION_TTL_SECONDS: ttl }).success,
  ).toBe(false);
});
