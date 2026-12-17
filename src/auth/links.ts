import { config } from "../config.ts";
import type { Port } from "../routes.ts";
import { createAuthorizationGrant } from "./tokens.ts";

type GrantLinkOptions = {
  secret: string;
  port: Port;
  targetPath?: string;
  origin?: string;
  ttlSeconds?: number;
};

export async function createGrantUrl({
  secret,
  port,
  targetPath = "/",
  origin = defaultOrigin(),
  ttlSeconds,
}: GrantLinkOptions): Promise<string> {
  const grant = await createAuthorizationGrant(secret, port, ttlSeconds);
  const base = new URL(`/${port}`, origin);
  const path = targetPath.startsWith("/") ? targetPath : `/${targetPath}`;
  const encodedPath = encodeURI(path).replaceAll("#", "%23");
  return `${base.href}#${grant}${encodedPath}`;
}

function defaultOrigin(): string {
  const { host, port } = config;
  const hostname =
    host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `http://${hostname}:${port}`;
}
