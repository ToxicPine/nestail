import { parseArgs } from "node:util";
import {
  createAuthorizationGrant,
  DEFAULT_GRANT_TTL_SECONDS,
  readAuthSecret,
} from "./auth.ts";
import { SCRAMJET_HOST, SCRAMJET_PORT } from "./constants.ts";
import { parseRoutePort } from "./routes.ts";

if (import.meta.main) {
  await main(Bun.argv.slice(2));
}

async function main(args: string[]): Promise<void> {
  const [command = "serve", ...rest] = args;

  switch (command) {
    case "serve":
      await serve();
      return;
    case "token":
      await printTokenUrl(rest);
      return;
    case "help":
    case "--help":
    case "-h":
      printUsage();
      return;
    default:
      console.error(`Unknown command: ${command}`);
      printUsage();
      process.exit(2);
  }
}

async function serve(): Promise<void> {
  const { startServer } = await import("./server.ts");
  startServer();
}

function parseTokenArgs(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        ttl: { type: "string" },
        origin: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Invalid arguments.",
    );
    process.exit(2);
  }
}

async function printTokenUrl(args: string[]): Promise<void> {
  const { values, positionals } = parseTokenArgs(args);

  if (values.help) {
    printTokenUsage();
    return;
  }

  const port = parseRoutePort(positionals[0] ?? "");
  if (!port.ok) {
    console.error(port.error.message);
    process.exit(2);
  }

  const secret = readAuthSecret();
  if (!secret) {
    console.error("NESTAIL_AUTH_SECRET is required to generate auth tokens.");
    process.exit(2);
  }

  const ttl = parseTtlSeconds(values.ttl);
  const targetPath = normalizeTargetPath(positionals[1] ?? "/");
  const origin = parseOrigin(values.origin);
  const grant = await createAuthorizationGrant(secret, port.value, ttl);

  const base = new URL(`/${port.value}`, origin);
  console.log(
    `${base.href}#${grant}${encodeTargetPathForFragment(targetPath)}`,
  );
}

function parseTtlSeconds(value: string | undefined): number {
  if (value === undefined) return DEFAULT_GRANT_TTL_SECONDS;

  if (!/^[1-9]\d*$/.test(value)) {
    console.error("--ttl must be a positive integer number of seconds.");
    process.exit(2);
  }

  return Number(value);
}

function parseOrigin(value: string | undefined): string {
  if (value !== undefined) {
    try {
      const origin = new URL(value);
      return origin.origin;
    } catch {
      console.error("--origin must be an absolute URL.");
      process.exit(2);
    }
  }

  return `http://${formatUrlHost(SCRAMJET_HOST)}:${SCRAMJET_PORT}`;
}

function formatUrlHost(host: string): string {
  if (host.includes(":") && !host.startsWith("[") && !host.endsWith("]")) {
    return `[${host}]`;
  }
  return host;
}

function normalizeTargetPath(value: string): string {
  return value.startsWith("/") ? value : `/${value}`;
}

function encodeTargetPathForFragment(path: string): string {
  return encodeURI(path).replaceAll("#", "%23");
}

function printUsage(): void {
  console.error(`Usage:
  nestail serve
  nestail token <port> [target-path] [--ttl seconds] [--origin url]`);
}

function printTokenUsage(): void {
  console.error(`Usage:
  nestail token <port> [target-path] [--ttl seconds] [--origin url]

Example:
  NESTAIL_AUTH_SECRET=... nestail token 3000 /dashboard`);
}
