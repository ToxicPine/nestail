import { z } from "zod";
import { err, ok, type Result } from "./result.ts";
import type { Port } from "./routes.ts";

export const AUTH_COOKIE_NAME = "nestail_auth";
export const DEFAULT_GRANT_TTL_SECONDS = 20 * 60;
export const DEFAULT_SESSION_TTL_SECONDS = 3 * 24 * 60 * 60;

const GRANT_TYPE = "nestail-auth-grant";
const SESSION_TYPE = "nestail-auth-session";
const JWT_HEADER = { alg: "HS256", typ: "JWT" } as const;

const consumedGrantExpiresAtById = new Map<string, number>();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const base64url = { alphabet: "base64url", omitPadding: true } as const;

type AuthError = {
  status: number;
  code: string;
  message: string;
};

export type RedeemedSession = {
  token: string;
  maxAge: number;
};

const JwtHeaderSchema = z.object({
  alg: z.literal(JWT_HEADER.alg),
  typ: z.literal(JWT_HEADER.typ),
});

const TokenPayloadSchema = z.record(z.string(), z.unknown());
type TokenPayload = z.infer<typeof TokenPayloadSchema>;

const ClaimsSchema = z.object({
  route: z.string().min(1),
  iat: z.number().int(),
  exp: z.number().int(),
});

const GrantClaimsSchema = ClaimsSchema.extend({
  typ: z.literal(GRANT_TYPE),
  jti: z.string().min(1),
});
type GrantClaims = z.infer<typeof GrantClaimsSchema>;

const SessionClaimsSchema = ClaimsSchema.extend({
  typ: z.literal(SESSION_TYPE),
  sid: z.string().min(1),
});
type SessionClaims = z.infer<typeof SessionClaimsSchema>;

export function authSecret(): string | null {
  const value = Bun.env.NESTAIL_AUTH_SECRET?.trim();
  return value ? value : null;
}

export async function createAuthorizationGrant(
  secret: string,
  route: Port,
  ttlSeconds = DEFAULT_GRANT_TTL_SECONDS,
): Promise<string> {
  const now = unixSeconds();
  return signToken(secret, {
    typ: GRANT_TYPE,
    route,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + ttlSeconds,
  });
}

export async function redeemAuthorizationGrant(
  secret: string,
  route: Port,
  grant: string,
): Promise<Result<RedeemedSession, AuthError>> {
  const payload = await verifyToken(secret, grant);
  if (!payload.ok) return payload;

  const claims = GrantClaimsSchema.safeParse(payload.value);
  if (!claims.success) {
    return authErr(401, "GRANT_INVALID", "Authorization grant invalid.");
  }

  const now = unixSeconds();
  if (claims.data.exp <= now) {
    return authErr(401, "GRANT_EXPIRED", "Authorization grant expired.");
  }

  if (claims.data.route !== route) {
    return authErr(403, "GRANT_ROUTE_MISMATCH", "Authorization grant denied.");
  }

  pruneConsumedGrants(now);
  if (consumedGrantExpiresAtById.has(claims.data.jti)) {
    return authErr(401, "GRANT_CONSUMED", "Authorization grant already used.");
  }
  consumedGrantExpiresAtById.set(claims.data.jti, claims.data.exp);

  const session = await createSessionToken(secret, route);
  return ok({
    token: session.token,
    maxAge: session.expiresAt - now,
  });
}

export async function isSessionTokenValid(
  token: string,
  secret: string,
  route: Port,
): Promise<boolean> {
  const payload = await verifyToken(secret, token);
  if (!payload.ok) return false;

  const claims = SessionClaimsSchema.safeParse(payload.value);
  return claims.success && claims.data.route === route &&
    claims.data.exp > unixSeconds();
}

async function createSessionToken(
  secret: string,
  route: Port,
): Promise<{ token: string; expiresAt: number }> {
  const now = unixSeconds();
  const expiresAt = now + DEFAULT_SESSION_TTL_SECONDS;
  const token = await signToken(secret, {
    typ: SESSION_TYPE,
    route,
    sid: crypto.randomUUID(),
    iat: now,
    exp: expiresAt,
  });

  return { token, expiresAt };
}

async function signToken(
  secret: string,
  payload: GrantClaims | SessionClaims,
): Promise<string> {
  const header = encodeJson(JWT_HEADER);
  const body = encodeJson(payload);
  const signingInput = `${header}.${body}`;
  const signature = await hmacSign(secret, signingInput);
  return `${signingInput}.${signature.toBase64(base64url)}`;
}

async function verifyToken(
  secret: string,
  token: string,
): Promise<Result<TokenPayload, AuthError>> {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return authErr(401, "TOKEN_INVALID", "Auth token invalid.");
  }

  const [headerPart, payloadPart, signaturePart] = parts;
  const signingInput = `${headerPart}.${payloadPart}`;
  let signature: Uint8Array<ArrayBuffer>;
  try {
    signature = Uint8Array.fromBase64(signaturePart, base64url);
  } catch {
    return authErr(401, "TOKEN_INVALID", "Auth token invalid.");
  }

  if (!(await hmacVerify(secret, signingInput, signature))) {
    return authErr(401, "TOKEN_INVALID", "Auth token invalid.");
  }

  let header: unknown;
  let payload: unknown;
  try {
    header = decodeJson(headerPart);
    payload = decodeJson(payloadPart);
  } catch {
    return authErr(401, "TOKEN_INVALID", "Auth token invalid.");
  }

  if (!JwtHeaderSchema.safeParse(header).success) {
    return authErr(401, "TOKEN_INVALID", "Auth token invalid.");
  }

  const parsedPayload = TokenPayloadSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return authErr(401, "TOKEN_INVALID", "Auth token invalid.");
  }

  return ok(parsedPayload.data);
}

async function hmacSign(secret: string, value: string): Promise<Uint8Array> {
  const key = await hmacKey(secret, ["sign"]);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(value),
  );
  return new Uint8Array(signature);
}

async function hmacVerify(
  secret: string,
  value: string,
  signature: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  const key = await hmacKey(secret, ["verify"]);
  return crypto.subtle.verify(
    "HMAC",
    key,
    signature,
    encoder.encode(value),
  );
}

function hmacKey(
  secret: string,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages,
  );
}

function encodeJson(value: unknown): string {
  return encoder.encode(JSON.stringify(value)).toBase64(base64url);
}

function decodeJson(value: string): unknown {
  return JSON.parse(decoder.decode(Uint8Array.fromBase64(value, base64url)));
}

function pruneConsumedGrants(now: number): void {
  for (const [id, expiresAt] of consumedGrantExpiresAtById) {
    if (expiresAt <= now) consumedGrantExpiresAtById.delete(id);
  }
}

function authErr(
  status: number,
  code: string,
  message: string,
): Result<never, AuthError> {
  return err({ status, code, message });
}

function unixSeconds(): number {
  return Math.floor(Date.now() / 1000);
}
