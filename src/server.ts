import { baremuxPath } from "@mercuryworkshop/bare-mux/node";
import { scramjetPath } from "@mercuryworkshop/scramjet/path";
import { serveStatic } from "./assets.ts";
import { readAuthSecret } from "./auth.ts";
import {
  serviceWorkerScript,
  shellResponse,
  transportModule,
} from "./browser.ts";
import { createAuthMiddleware } from "./middleware.ts";
import { SCRAMJET_HOST, SCRAMJET_PORT } from "./constants.ts";
import { bareError, errorResponse, javascript, json } from "./responses.ts";
import { parseRoutePort } from "./routes.ts";
import {
  handleTransport,
  transportWebSocket,
  type TransportData,
} from "./transport.ts";

const SCRAMJET_ASSET_PREFIX = "/__scramjet/";
const BAREMUX_ASSET_PREFIX = "/__baremux/";
const TRANSPORT_PREFIX = "/__transport/";

if (
  !Number.isInteger(SCRAMJET_PORT) ||
  SCRAMJET_PORT < 1 ||
  SCRAMJET_PORT > 65535
) {
  console.error("SCRAMJET_PORT must be an integer from 1 to 65535.");
  process.exit(1);
}

const auth = createAuthMiddleware(readAuthSecret());

export function startServer() {
  const server = Bun.serve({
    hostname: SCRAMJET_HOST,
    port: SCRAMJET_PORT,
    development: false,
    fetch: handleRequest,
    websocket: transportWebSocket,
  });
  console.error(`Listening on ${server.url}`);
  return server;
}

if (import.meta.main) {
  startServer();
}

async function handleRequest(
  request: Request,
  server: Bun.Server<TransportData>,
): Promise<Response | undefined> {
  const url = new URL(request.url);

  if (url.pathname === "/__health") {
    return json({ ok: true });
  }

  if (url.pathname === "/__scramjet-sw.js") {
    return javascript(serviceWorkerScript);
  }

  if (url.pathname === "/__route-proxy/transport.js") {
    return javascript(transportModule);
  }

  if (url.pathname === "/__auth/consume") {
    return auth.redeemGrant(request);
  }

  if (url.pathname.startsWith(SCRAMJET_ASSET_PREFIX)) {
    return serveStatic(url.pathname, SCRAMJET_ASSET_PREFIX, scramjetPath);
  }

  if (url.pathname.startsWith(BAREMUX_ASSET_PREFIX)) {
    return serveStatic(url.pathname, BAREMUX_ASSET_PREFIX, baremuxPath);
  }

  if (url.pathname.startsWith(TRANSPORT_PREFIX)) {
    const id = url.pathname.split("/")[2];
    if (!id) return bareError(400, "MISSING_ROUTE", "Missing transport route.");

    const port = parseRoutePort(id);
    if (!port.ok) {
      return bareError(port.error.status, "INVALID_ROUTE", port.error.message);
    }

    const denied = await auth.guardTransport(request, port.value);
    return denied ?? handleTransport(request, port.value, server);
  }

  const id = url.pathname.split("/")[1];
  if (!id) return errorResponse(404, "Route id required.");

  const port = parseRoutePort(id);
  if (!port.ok) return errorResponse(port.error.status, port.error.message);

  const denied = await auth.guardShell(request, port.value);
  return denied ?? shellResponse(port.value);
}
