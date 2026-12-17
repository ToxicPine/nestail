export function json(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export function bareError(
  status: number,
  code: string,
  message: string,
): Response {
  return json({ code, id: code.toLowerCase(), message }, status);
}

export function javascript(source: string): Response {
  return new Response(source, {
    headers: { "content-type": "text/javascript; charset=utf-8" },
  });
}

export function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export function errorResponse(status: number, message: string): Response {
  const escaped = message
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

  return html(
    `<!doctype html>
<meta charset="utf-8">
<title>${escaped}</title>
<h1>${escaped}</h1>`,
    status,
  );
}
