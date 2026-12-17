export const SCRAMJET_HOST = Bun.env.SCRAMJET_HOST ?? "localhost";
export const SCRAMJET_PORT = Number(Bun.env.SCRAMJET_PORT ?? 4096);

export const INTERNAL_PREFIXES = [
  "__scramjet",
  "__scramjet-sw.js",
  "__baremux",
  "__route-proxy",
  "__transport",
  "__health",
];
