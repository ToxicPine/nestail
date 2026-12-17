import { parseArgs } from "node:util";
import { createGrantUrl } from "./auth/links.ts";
import { config } from "./config.ts";
import { parseRoutePort } from "./routes.ts";

if (import.meta.main) {
  await main(Bun.argv.slice(2));
}

async function main(args: string[]): Promise<void> {
  const [command = "serve", ...rest] = args;

  switch (command) {
    case "serve": {
      const { startServer } = await import("./server.ts");
      startServer();
      return;
    }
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

  if (!config.authSecret) {
    console.error("NESTAIL_AUTH_SECRET is required to generate auth tokens.");
    process.exit(2);
  }

  const url = await createGrantUrl({
    secret: config.authSecret,
    port: port.value,
    targetPath: positionals[1],
    ttlSeconds: parseTtlSeconds(values.ttl),
    origin: parseOrigin(values.origin),
  });
  console.log(url);
}

function parseTtlSeconds(value: string | undefined): number | undefined {
  if (value === undefined) return;

  if (!/^[1-9]\d*$/.test(value)) {
    console.error("--ttl must be a positive integer number of seconds.");
    process.exit(2);
  }

  return Number(value);
}

function parseOrigin(value: string | undefined): string | undefined {
  if (value === undefined) return;
  try {
    return new URL(value).origin;
  } catch {
    console.error("--origin must be an absolute URL.");
    process.exit(2);
  }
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
