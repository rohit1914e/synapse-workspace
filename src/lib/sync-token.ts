import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Short-lived signed tokens shared by the Next app and the sync server.
 * Format: base64url(JSON claims) "." base64url(HMAC-SHA256). No dependency on
 * Next or Prisma, so the sync server imports this file directly.
 *
 * - "client" tokens let one browser tab open one Yjs document (or the
 *   workspace channel) for a minute; the sync server still re-checks the
 *   membership and role in the database on every connection.
 * - "internal" tokens authenticate the Next server's calls to the sync
 *   server's HTTP endpoints (save version, restore, broadcast, revoke).
 */
export type ClientClaims = {
  aud: "client";
  /** User id. */
  sub: string;
  /** Hocuspocus document name this token is valid for, e.g. "doc:<id>" or "ws:<id>". */
  doc: string;
  ws: string;
  exp: number;
};

export type InternalClaims = { aud: "internal"; exp: number };

export type SyncClaims = ClientClaims | InternalClaims;

export const CLIENT_TOKEN_SECONDS = 60;

function secretKey(secret: string | undefined): string {
  if (!secret || secret.length < 32) {
    throw new Error("SYNC_SECRET must be set to at least 32 characters (see .env.example).");
  }
  return secret;
}

function mac(secret: string, body: string): Buffer {
  return createHmac("sha256", secretKey(secret)).update(`synapse.v1.${body}`).digest();
}

export function signSyncToken(claims: SyncClaims, secret = process.env.SYNC_SECRET): string {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${mac(secret!, body).toString("base64url")}`;
}

export class SyncTokenError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "SyncTokenError";
  }
}

export function verifySyncToken(token: string, secret = process.env.SYNC_SECRET, now = Date.now()): SyncClaims {
  if (typeof token !== "string" || token.length > 2048) throw new SyncTokenError("malformed token");
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) throw new SyncTokenError("malformed token");
  const expected = mac(secret!, body);
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new SyncTokenError("bad signature");
  let claims: SyncClaims;
  try {
    claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    throw new SyncTokenError("malformed token");
  }
  if (typeof claims?.exp !== "number" || claims.exp * 1000 <= now) throw new SyncTokenError("token expired");
  if (claims.aud === "client") {
    if (typeof claims.sub !== "string" || typeof claims.doc !== "string" || typeof claims.ws !== "string") {
      throw new SyncTokenError("malformed token");
    }
  } else if (claims.aud !== "internal") {
    throw new SyncTokenError("wrong audience");
  }
  return claims;
}

export function clientToken(sub: string, doc: string, ws: string, secret?: string, now = Date.now()): string {
  return signSyncToken({ aud: "client", sub, doc, ws, exp: Math.floor(now / 1000) + CLIENT_TOKEN_SECONDS }, secret);
}

export function internalToken(secret?: string, now = Date.now()): string {
  return signSyncToken({ aud: "internal", exp: Math.floor(now / 1000) + 30 }, secret);
}

/** Hocuspocus document names. */
export const docName = (documentId: string) => `doc:${documentId}`;
export const channelName = (workspaceId: string) => `ws:${workspaceId}`;

export function parseDocName(name: string): { type: "doc" | "ws"; id: string } | null {
  const m = /^(doc|ws):([a-z0-9]{10,40})$/.exec(name);
  return m ? { type: m[1] as "doc" | "ws", id: m[2] } : null;
}
