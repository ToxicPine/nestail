import { parseArgs } from "node:util";
import { createGrantUrl } from "./auth/links.ts";
import { ConfigSchema } from "./config.ts";
import { parseRoutePort } from "./routes.ts";

if (import.meta.main) {
  await main(Bun.argv.slice(2));
}

async function main(args: string[]): Promise<void> {
  const { values, positionals } = parseCommand(args);
  const [command = "serve", route, targetPath] = positionals;
  if (values.help || command === "help") return printUsage();
  if (command !== "serve" && command !== "token") {
    console.error(`Unknown command: ${command}`);
    printUsage();
    process.exit(2);
  }

  const result = ConfigSchema.safeParse(Bun.env);
  if (!result.success) {
    for (const issue of result.error.issues) {
      console.error(`Invalid ${issue.path.join(".")}: ${issue.message}`);
    }
    process.exit(2);
  }

  const config = result.data;
  if (command === "serve") {
    const { startServer } = await import("./server.ts");
    startServer(config);
    return;
  }

  const port = parseRoutePort(route ?? "");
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
    targetPath,
    ttlSeconds: config.grantTtlSeconds,
    origin: config.origin,
  });
  console.log(url);
}

function parseCommand(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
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

function printUsage(): void {
  console.error(`Usage:
  nestail serve
  nestail token <port> [target-path]

Example:
  NESTAIL_AUTH_SECRET=... nestail token 3000 /dashboard`);
}
