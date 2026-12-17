export const config = {
  host: Bun.env.SCRAMJET_HOST ?? "localhost",
  port: Number(Bun.env.SCRAMJET_PORT ?? 4096),
  authSecret: Bun.env.NESTAIL_AUTH_SECRET?.trim() || null,
  trustProxyHeaders: Bun.env.NESTAIL_TRUST_PROXY_HEADERS !== "0",
  grantTtlSeconds: 20 * 60,
  sessionTtlSeconds: 3 * 24 * 60 * 60,
};
