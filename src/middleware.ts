import { z } from "zod";
import {
  AUTH_COOKIE_NAME,
  isSessionTokenValid,
  redeemAuthorizationGrant,
  type RedeemedSession,
} from "./auth.ts";
import { grantRedemptionPage } from "./browser.ts";
import { bareError, errorResponse, json } from "./responses.ts";
import { parseRoutePort, type Port } from "./routes.ts";

const GrantRedemptionSchema = z.object({
  route: z.string(),
  grant: z.string(),
});

export function createAuthMiddleware(secret: string | null) {
  return {
    redeemGrant: (request: Request) => handleGrantRedemption(request, secret),
    async guardShell(request: Request, port: Port) {
      if (!secret) return null;

      // /:port handles grant links. Everything after /:port/ belongs to the app.
      if (new URL(request.url).pathname === `/${port}`)
        return grantRedemptionPage();
      if (await hasValidSession(request, secret, port)) return null;
      return errorResponse(401, "Authentication required.");
    },
    async guardTransport(request: Request, port: Port) {
      if (!secret || (await hasValidSession(request, secret, port)))
        return null;
      return bareError(401, "UNAUTHENTICATED", "Authentication required.");
    },
  };
}

async function handleGrantRedemption(
  request: Request,
  secret: string | null,
): Promise<Response> {
  if (!secret) {
    return json(
      { code: "AUTH_DISABLED", message: "Auth is not enabled." },
      404,
    );
  }
  if (request.method !== "POST") {
    return json(
      { code: "METHOD_NOT_ALLOWED", message: "Method not allowed." },
      405,
    );
  }

  const payload: unknown = await request.json().catch(() => null);
  const body = GrantRedemptionSchema.safeParse(payload);
  if (!body.success) {
    return json(
      { code: "INVALID_BODY", message: "Invalid auth request." },
      400,
    );
  }

  const port = parseRoutePort(body.data.route);
  if (!port.ok) {
    const { status, message } = port.error;
    return json({ code: "INVALID_ROUTE", message }, status);
  }

  const redeemed = await redeemAuthorizationGrant(
    secret,
    port.value,
    body.data.grant,
  );
  if (!redeemed.ok) {
    const { status, code, message } = redeemed.error;
    return json({ code, message }, status);
  }

  const response = json({ ok: true });
  setAuthCookie(
    response.headers,
    port.value,
    redeemed.value,
    isSecureRequest(request),
  );
  return response;
}

function sessionCookieName(port: Port): string {
  return `${AUTH_COOKIE_NAME}_${port}`;
}

async function hasValidSession(
  request: Request,
  secret: string,
  port: Port,
): Promise<boolean> {
  const cookies = new Bun.CookieMap(request.headers.get("cookie") ?? "");
  // Existing sessions used one cookie. Its signed route must still match.
  const token =
    cookies.get(sessionCookieName(port)) ?? cookies.get(AUTH_COOKIE_NAME);
  if (!token) return false;
  return isSessionTokenValid(token, secret, port);
}

function setAuthCookie(
  headers: Headers,
  port: Port,
  session: RedeemedSession,
  secure: boolean,
): void {
  const cookie = new Bun.Cookie({
    name: sessionCookieName(port),
    value: session.token,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure,
    maxAge: session.maxAge,
  });
  headers.set("set-cookie", cookie.serialize());
}

function isSecureRequest(request: Request): boolean {
  if (new URL(request.url).protocol === "https:") return true;
  if (Bun.env.NESTAIL_TRUST_PROXY_HEADERS === "0") return false;

  return (
    request.headers.get("x-forwarded-proto") === "https" ||
    request.headers.get("x-forwarded-ssl") === "on"
  );
}
