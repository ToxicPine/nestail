import type { RouteError } from "./errors.ts";
import { z } from "zod";
import {
  canTransportTo,
  parsePublicRouteId,
  type RouteTargetGetter,
} from "./routes.ts";

const BareHeadersSchema = z.record(
  z.string(),
  z.union([z.string(), z.array(z.string())]),
);

export async function handleTransport(
  request: Request,
  getRouteTarget: RouteTargetGetter,
  server: Bun.Server<TransportData>,
): Promise<Response | undefined> {
  const routeId = transportRouteIdFromRequest(request);
  if (!routeId) {
    return bareError(400, "MISSING_ROUTE", "Missing transport route.");
  }

  const validRouteId = parsePublicRouteId(routeId);
  if (!validRouteId.ok) {
    return bareRouteError(validRouteId.error);
  }

  const target = await getRouteTarget(validRouteId.value);
  if (!target.ok) {
    return bareRouteError(target.error);
  }

  if (request.headers.get("upgrade")?.toLowerCase() === "websocket") {
    const data = { target: target.value, upstream: null };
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

  if (!canTransportTo(remote, target.value)) {
    return bareError(403, "DENIED_REMOTE", "Transport target denied.");
  }

  let upstreamHeaders: Headers;
  try {
    upstreamHeaders = requestHeadersFromBare(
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
      "x-bare-headers": JSON.stringify(headersObject(upstream.headers)),
    });

    return new Response(upstream.body, { status: 200, headers });
  } catch (error) {
    console.error("Transport request failed:", remote.href, error);
    return bareError(502, "UPSTREAM_FAILED", "Transport request failed.");
  }
}

export type TransportData = {
  target: URL;
  upstream: WebSocket | null;
};

const ConnectSchema = z.object({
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

    let message: z.infer<typeof ConnectSchema>;
    try {
      message = ConnectSchema.parse(JSON.parse(String(data)));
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

    if (!canTransportTo(remote, socket.data.target)) {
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
      socket.send(JSON.stringify({ type: "open", protocol: upstream.protocol }));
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

export function transportRouteIdFromRequest(request: Request): string | null {
  const url = new URL(request.url);
  const [, prefix, id = ""] = url.pathname.split("/");
  if (prefix !== "__transport") return null;
  return id || null;
}

function requestHeadersFromBare(value: string | null): Headers {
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
      ]
        .includes(lower)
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

function headersObject(headers: Headers): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, value] of headers) {
    output[key] = value;
  }
  return output;
}

function bareError(status: number, code: string, message: string): Response {
  return new Response(
    JSON.stringify({ code, id: code.toLowerCase(), message }),
    {
      status,
      headers: { "content-type": "application/json; charset=utf-8" },
    },
  );
}

function bareRouteError(error: RouteError): Response {
  switch (error.category) {
    case "bad-route":
      return bareError(error.status, "INVALID_ROUTE", error.message);
    case "config-error":
      return bareError(error.status, "ROUTE_CONFIG_INVALID", error.message);
    case "asset-missing":
      return bareError(error.status, "ROUTE_ERROR", error.message);
  }
}

export function localTransportModule(): string {
  return `
// BareMux shares this transport across tabs. Pick the port for each destination.
function transportUrl(remote) {
  return new URL("/__transport/" + (remote.port || "80") + "/v3/", location.origin);
}

export default class LocalTransport {
  ready = true;

  async init() {
    this.ready = true;
  }

  meta() {
    return {};
  }

  async request(remote, method, body, headers, signal) {
    const response = await fetch(transportUrl(remote), {
      method,
      body: body === undefined ? null : body,
      signal,
      headers: this.createBareHeaders(remote, headers)
    });

    if (!response.ok) {
      throw new Error((await response.json()).message || "Transport request failed.");
    }

    const bareHeaders = this.readBareHeaders(response.headers);
    return {
      body: response.body,
      headers: bareHeaders.headers,
      status: bareHeaders.status,
      statusText: bareHeaders.statusText
    };
  }

  connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
    const wsUrl = transportUrl(url);
    wsUrl.protocol = wsUrl.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(wsUrl);
    socket.binaryType = "arraybuffer";

    const firstMessage = (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        onerror("Transport websocket failed.");
        socket.close();
        return;
      }

      if (message.type !== "open") {
        onerror("Transport websocket failed.");
        return;
      }
      onopen(message.protocol || "");
      socket.removeEventListener("message", firstMessage);
      socket.addEventListener("message", (messageEvent) => onmessage(messageEvent.data));
    };

    socket.addEventListener("message", firstMessage);
    socket.addEventListener("close", (event) => onclose(event.code, event.reason));
    socket.addEventListener("error", () => onerror("Transport websocket failed."));
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({
        type: "connect",
        remote: url.toString(),
        protocols,
        headers: requestHeaders
      }));
    }, { once: true });

    return [
      (data) => socket.send(data),
      (code, reason) => socket.close(code, reason)
    ];
  }

  createBareHeaders(remote, headers) {
    return new Headers({
      "x-bare-url": remote.toString(),
      "x-bare-headers": JSON.stringify(headers)
    });
  }

  readBareHeaders(headers) {
    return {
      status: Number(headers.get("x-bare-status") || "200"),
      statusText: headers.get("x-bare-status-text") || "",
      headers: JSON.parse(headers.get("x-bare-headers") || "{}")
    };
  }
}
`;
}
