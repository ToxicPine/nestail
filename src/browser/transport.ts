import type { BareTransport } from "@mercuryworkshop/bare-mux";

// BareMux shares this transport across tabs. Pick the port for each destination.
function transportUrl(remote: URL): URL {
  return new URL(`/__transport/${remote.port || "80"}/v3/`, location.origin);
}

export default class LocalTransport implements BareTransport {
  ready = true;

  async init() {
    this.ready = true;
  }

  meta() {
    return {};
  }

  request: BareTransport["request"] = async (
    remote,
    method,
    body,
    headers,
    signal,
  ) => {
    // Browsers cannot stream request bodies over Nestail's HTTP/1.1 connection.
    if (body instanceof ReadableStream) {
      body = await new Response(body).arrayBuffer();
    }

    const response = await fetch(transportUrl(remote), {
      method,
      body,
      signal,
      headers: {
        "x-bare-url": remote.href,
        "x-bare-headers": JSON.stringify(headers),
      },
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Transport request failed.");
    }

    return {
      body: response.body ?? new ArrayBuffer(0),
      headers: JSON.parse(response.headers.get("x-bare-headers") ?? "{}"),
      status: Number(response.headers.get("x-bare-status") ?? 200),
      statusText: response.headers.get("x-bare-status-text") ?? "",
    };
  };

  connect: BareTransport["connect"] = (
    url,
    protocols,
    headers,
    onopen,
    onmessage,
    onclose,
    onerror,
  ) => {
    const wsUrl = transportUrl(url);
    wsUrl.protocol = wsUrl.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(wsUrl);
    socket.binaryType = "arraybuffer";

    socket.onopen = () => {
      const connect = { type: "connect", remote: url.href, protocols, headers };
      socket.send(JSON.stringify(connect));
    };
    socket.onclose = (event) => onclose(event.code, event.reason);
    socket.onerror = () => onerror("Transport websocket failed.");
    socket.onmessage = (event) => {
      let message: { type?: unknown; protocol?: unknown } | null;
      try {
        message = JSON.parse(event.data);
      } catch {
        socket.close();
        return onerror("Invalid transport response.");
      }
      if (message?.type !== "open" || typeof message.protocol !== "string") {
        socket.close();
        return onerror("Transport websocket failed.");
      }
      onopen(message.protocol);
      socket.onmessage = (event) => onmessage(event.data);
    };

    return [
      (data) => socket.send(data),
      (code, reason) => socket.close(code, reason),
    ];
  };
}
