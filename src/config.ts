import { z } from "zod";

const positiveInteger = z
  .string()
  .regex(/^[1-9]\d*$/, "Expected a positive integer")
  .transform(Number)
  .pipe(z.int().positive());

const ttlSeconds = positiveInteger.refine(
  (seconds) => Number.isSafeInteger(Math.floor(Date.now() / 1000) + seconds),
  "TTL is too large for a safe expiry timestamp",
);

const bindHost = z.union(
  [
    z.ipv6(),
    z
      .hostname()
      .refine(
        (value) =>
          URL.parse(`http://${value}`)?.hostname === value.toLowerCase(),
      ),
  ],
  { error: "Expected a hostname or IP address" },
);

const origin = z
  .url({ protocol: /^https?$/ })
  .regex(
    /^https?:\/\/[^/?#@\\\s]+\/?$/i,
    "Expected an origin such as https://example.com",
  );

export const ConfigSchema = z
  .object({
    NESTAIL_HOST: bindHost.default("localhost"),
    NESTAIL_PORT: positiveInteger.pipe(z.number().max(65535)).default(4096),
    NESTAIL_AUTH_SECRET: z.string().trim().min(1).optional(),
    NESTAIL_GRANT_TTL_SECONDS: ttlSeconds.default(20 * 60),
    NESTAIL_SESSION_TTL_SECONDS: ttlSeconds.default(3 * 24 * 60 * 60),
    NESTAIL_TRUST_PROXY_HEADERS: z
      .stringbool({
        truthy: ["true", "1"],
        falsy: ["false", "0"],
      })
      .default(true),
    NESTAIL_ORIGIN: origin.optional(),
  })
  .transform((env) => {
    const host = env.NESTAIL_HOST;
    const port = env.NESTAIL_PORT;
    const hostname = host.includes(":") ? `[${host}]` : host;

    return {
      host,
      port,
      origin: env.NESTAIL_ORIGIN
        ? new URL(env.NESTAIL_ORIGIN).origin
        : `http://${hostname}:${port}`,
      authSecret: env.NESTAIL_AUTH_SECRET ?? null,
      grantTtlSeconds: env.NESTAIL_GRANT_TTL_SECONDS,
      sessionTtlSeconds: env.NESTAIL_SESSION_TTL_SECONDS,
      trustProxyHeaders: env.NESTAIL_TRUST_PROXY_HEADERS,
    };
  });

export type Config = z.infer<typeof ConfigSchema>;
