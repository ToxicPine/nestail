import { z } from "zod";

const positiveInteger = z
  .string()
  .regex(/^[1-9]\d*$/, "Expected a positive integer")
  .transform(Number)
  .pipe(z.int().positive());

export const ConfigSchema = z
  .object({
    NESTAIL_HOST: z.union([z.hostname(), z.ipv6()]).default("localhost"),
    NESTAIL_PORT: positiveInteger.pipe(z.number().max(65535)).default(4096),
    NESTAIL_AUTH_SECRET: z.string().trim().min(1).optional(),
    NESTAIL_GRANT_TTL_SECONDS: positiveInteger.default(20 * 60),
    NESTAIL_SESSION_TTL_SECONDS: positiveInteger.default(3 * 24 * 60 * 60),
    NESTAIL_TRUST_PROXY_HEADERS: z
      .stringbool({
        truthy: ["true", "1"],
        falsy: ["false", "0"],
      })
      .default(true),
    NESTAIL_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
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
