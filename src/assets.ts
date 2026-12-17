import { join, normalize, relative } from "node:path";
import { errorResponse } from "./responses.ts";

export async function serveStatic(
  pathname: string,
  prefix: string,
  root: string,
): Promise<Response> {
  let relativePath: string;
  try {
    relativePath = decodeURIComponent(pathname.slice(prefix.length));
  } catch {
    return errorResponse(404, "Asset not found.");
  }

  const filePath = normalize(join(root, relativePath));
  const staticRelativePath = relative(root, filePath);

  if (
    staticRelativePath.startsWith("..") ||
    staticRelativePath.startsWith("/")
  ) {
    return errorResponse(404, "Asset not found.");
  }

  try {
    const file = Bun.file(filePath);
    if (!(await file.exists())) {
      return errorResponse(404, "Asset not found.");
    }
    return new Response(file, {
      headers: { "content-type": contentType(filePath) },
    });
  } catch {
    return errorResponse(404, "Asset not found.");
  }
}

function contentType(filePath: string): string {
  if (filePath.endsWith(".js") || filePath.endsWith(".mjs")) {
    return "text/javascript; charset=utf-8";
  }
  if (filePath.endsWith(".wasm")) return "application/wasm";
  if (filePath.endsWith(".map") || filePath.endsWith(".json")) {
    return "application/json; charset=utf-8";
  }
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  return "application/octet-stream";
}
