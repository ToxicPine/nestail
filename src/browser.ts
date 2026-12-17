import { readFileSync } from "node:fs";
import { html } from "./responses.ts";
import { targetOriginForPort, type Port } from "./routes.ts";

const transpiler = new Bun.Transpiler({ loader: "ts", target: "browser" });

function transpileBrowserScript(name: string): string {
  const path = `${import.meta.dir}/browser/${name}.ts`;
  return transpiler.transformSync(readFileSync(path, "utf8"));
}

const shellScript = transpileBrowserScript("shell");
const authBootstrapScript = transpileBrowserScript("auth");
export const serviceWorkerScript = transpileBrowserScript("worker");
export const transportModule = transpileBrowserScript("transport");

export function shellResponse(port: Port): Response {
  return html(`<!doctype html>
<html data-target="${targetOriginForPort(port).origin}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${port}</title>
<script type="importmap">
{
  "imports": {
    "@mercuryworkshop/scramjet/bundled": "/__scramjet/scramjet.bundle.js",
    "@mercuryworkshop/bare-mux": "/__baremux/index.mjs"
  }
}
</script>
<script type="module">${shellScript}</script>
<body></body>`);
}

export function authBootstrapResponse(authenticated: boolean): Response {
  return html(
    `<!doctype html>
<html data-authenticated="${authenticated}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Authentication required</title>
<script type="module">${authBootstrapScript}</script>
<body></body>`,
    authenticated ? 200 : 401,
  );
}
