import type { BareTransport } from "@mercuryworkshop/bare-mux";

export default class LocalTransport implements BareTransport {
  readonly base: URL;
  ready = true;

  constructor(server: string) {
    this.base = new URL("v3/", server);
  }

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

    const response = await fetch(this.base, {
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
    const wsUrl = new URL(this.base);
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
