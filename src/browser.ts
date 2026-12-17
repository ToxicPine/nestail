import { readFileSync } from "node:fs";
import { html } from "./responses.ts";
import { targetOrigin, type Port } from "./routes.ts";

const transpiler = new Bun.Transpiler({ loader: "ts", target: "browser" });

function script(name: string): string {
  const path = `${import.meta.dir}/browser/${name}.ts`;
  return transpiler.transformSync(readFileSync(path, "utf8"));
}

const shell = script("shell");
const auth = script("auth");
export const serviceWorker = script("worker");
export const transportModule = script("transport");

export function shellResponse(port: Port): Response {
  return html(`<!doctype html>
<html data-target="${targetOrigin(port).origin}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${port}</title>
<script type="module">${shell}</script>
<body></body>`);
}

export function authBootstrapResponse(): Response {
  return html(`<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Authentication required</title>
<script type="module">${auth}</script>
<body></body>`, 401);
}
