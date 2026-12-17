import { z } from "zod";
import { grantRedemptionPage } from "../browser.ts";
import type { Config } from "../config.ts";
import { bareError, errorResponse, json } from "../responses.ts";
import { parseRoutePort, type Port } from "../routes.ts";
import {
  isSessionTokenValid,
  redeemAuthorizationGrant,
  type RedeemedSession,
} from "./tokens.ts";

const GrantRedemptionSchema = z.object({
  route: z.string(),
  grant: z.string(),
});

type AuthConfig = Pick<
  Config,
  "authSecret" | "sessionTtlSeconds" | "trustProxyHeaders"
>;

export function createAuthMiddleware(config: AuthConfig) {
  const secret = config.authSecret;
  return {
    redeemGrant: (request: Request) => handleGrantRedemption(request, config),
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
  { authSecret, sessionTtlSeconds, trustProxyHeaders }: AuthConfig,
): Promise<Response> {
  if (!authSecret) {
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
    authSecret,
    port.value,
    body.data.grant,
    sessionTtlSeconds,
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
    isSecureRequest(request, trustProxyHeaders),
  );
  return response;
}

function sessionCookieName(port: Port): string {
  return `nestail_auth_${port}`;
}

async function hasValidSession(
  request: Request,
  secret: string,
  port: Port,
): Promise<boolean> {
  const cookies = new Bun.CookieMap(request.headers.get("cookie") ?? "");
  const token = cookies.get(sessionCookieName(port));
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

function isSecureRequest(
  request: Request,
  trustProxyHeaders: boolean,
): boolean {
  if (new URL(request.url).protocol === "https:") return true;
  if (!trustProxyHeaders) return false;

  return (
    request.headers.get("x-forwarded-proto") === "https" ||
    request.headers.get("x-forwarded-ssl") === "on"
  );
}
