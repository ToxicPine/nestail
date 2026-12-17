import { z } from "zod";
import { bareError } from "./responses.ts";
import { isAllowedTransportTarget, type Port } from "./routes.ts";

const BareHeadersSchema = z.record(
  z.string(),
  z.union([z.string(), z.array(z.string())]),
);

export async function handleTransport(
  request: Request,
  port: Port,
  server: Bun.Server<TransportData>,
): Promise<Response | undefined> {
  if (request.headers.get("upgrade")?.toLowerCase() === "websocket") {
    const data = { port, upstream: null };
    if (server.upgrade(request, { data })) return;
    return bareError(400, "INVALID_UPGRADE", "WebSocket upgrade failed.");
  }

  const remoteValue = request.headers.get("x-bare-url");
  if (!remoteValue) {
    return bareError(400, "MISSING_REMOTE", "Missing transport target.");
  }

  let remote: URL;
  try {
    remote = new URL(remoteValue);
  } catch {
    return bareError(400, "INVALID_REMOTE", "Invalid transport target.");
  }

  if (!isAllowedTransportTarget(remote, port)) {
    return bareError(403, "DENIED_REMOTE", "Transport target denied.");
  }

  let upstreamHeaders: Headers;
  try {
    upstreamHeaders = buildUpstreamHeaders(
      request.headers.get("x-bare-headers"),
    );
  } catch {
    return bareError(400, "INVALID_HEADERS", "Invalid transport headers.");
  }

  try {
    const upstream = await fetch(remote, {
      method: request.method,
      headers: upstreamHeaders,
      body: request.body,
      redirect: "manual",
    });

    const headers = new Headers({
      "x-bare-status": String(upstream.status),
      "x-bare-status-text": upstream.statusText,
      "x-bare-headers": JSON.stringify(headersToRecord(upstream.headers)),
    });

    return new Response(upstream.body, { status: 200, headers });
  } catch (error) {
    console.error("Transport request failed:", remote.href, error);
    return bareError(502, "UPSTREAM_FAILED", "Transport request failed.");
  }
}

export type TransportData = {
  port: Port;
  upstream: WebSocket | null;
};

const WebSocketConnectSchema = z.object({
  type: z.literal("connect"),
  remote: z.string(),
  protocols: z.array(z.string()).optional(),
});

export const transportWebSocket: Bun.WebSocketHandler<TransportData> = {
  message(socket, data) {
    if (socket.data.upstream) {
      if (socket.data.upstream.readyState !== WebSocket.OPEN) {
        socket.close(1002, "Transport not ready.");
        return;
      }
      socket.data.upstream.send(data);
      return;
    }

    let message: z.infer<typeof WebSocketConnectSchema>;
    try {
      message = WebSocketConnectSchema.parse(JSON.parse(String(data)));
    } catch {
      socket.close(1002, "Invalid transport message.");
      return;
    }

    let remote: URL;
    try {
      remote = new URL(message.remote);
    } catch {
      socket.close(1008, "Invalid transport target.");
      return;
    }

    if (!isAllowedTransportTarget(remote, socket.data.port)) {
      socket.close(1008, "Transport target denied.");
      return;
    }

    let upstream: WebSocket;
    try {
      upstream = new WebSocket(remote, message.protocols ?? []);
    } catch {
      socket.close(1002, "Invalid transport connect.");
      return;
    }
    socket.data.upstream = upstream;
    upstream.binaryType = "arraybuffer";
    upstream.addEventListener("open", () => {
      socket.send(
        JSON.stringify({ type: "open", protocol: upstream.protocol }),
      );
    });
    upstream.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
      if (typeof data === "string" || data instanceof ArrayBuffer) {
        socket.send(data);
      }
    });
    upstream.addEventListener("close", (event) => {
      socket.close(event.code, event.reason);
    });
    upstream.addEventListener("error", () => {
      socket.close(1011, "Transport websocket failed.");
    });
  },
  close(socket, code, reason) {
    const { upstream } = socket.data;
    if (code === 1000 || (code >= 3000 && code <= 4999)) {
      upstream?.close(code, reason);
    } else {
      upstream?.close();
    }
  },
};

function buildUpstreamHeaders(value: string | null): Headers {
  const headers = new Headers();
  if (!value) {
    return headers;
  }

  const parsed = parseBareHeaders(value);
  for (const [name, raw] of Object.entries(parsed)) {
    const lower = name.toLowerCase();
    if (
      [
        "connection",
        "content-length",
        "host",
        "keep-alive",
        "transfer-encoding",
        "upgrade",
      ].includes(lower)
    ) {
      continue;
    }

    const values = Array.isArray(raw) ? raw : [raw];
    for (const headerValue of values) {
      headers.append(name, headerValue);
    }
  }

  return headers;
}

function parseBareHeaders(value: string): Record<string, string | string[]> {
  const parsed: unknown = JSON.parse(value);
  return BareHeadersSchema.parse(parsed);
}

function headersToRecord(headers: Headers): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, value] of headers) {
    output[key] = value;
  }
  return output;
}
