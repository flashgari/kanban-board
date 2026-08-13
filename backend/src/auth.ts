import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import type { DB } from "./db.js";

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_DAYS = 30;

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return secret;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signAccessToken(userId: string): string {
  return jwt.sign({ sub: userId }, getJwtSecret(), { expiresIn: ACCESS_TOKEN_TTL_SECONDS });
}

export function verifyAccessToken(token: string): { userId: string } | null {
  try {
    const payload = jwt.verify(token, getJwtSecret());
    if (typeof payload === "object" && typeof payload.sub === "string") {
      return { userId: payload.sub };
    }
    return null;
  } catch {
    return null;
  }
}

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

/** Issues a new opaque refresh token, storing only its hash. */
export function issueRefreshToken(db: DB, userId: string): { rawToken: string; expiresAt: string } {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    "INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, revoked_at) VALUES (?, ?, ?, ?, NULL)"
  ).run(crypto.randomUUID(), userId, hashToken(rawToken), expiresAt);
  return { rawToken, expiresAt };
}

interface RefreshTokenRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
}

/**
 * Redeems a refresh token for a new (access, refresh) pair, rotating it
 * (the old one is revoked so it can never be redeemed again). If a
 * *previously revoked* token is redeemed again -- which can only happen
 * if a stolen copy is being replayed after the legitimate client already
 * rotated past it -- every refresh token for that user is revoked as a
 * defensive response, on the assumption the token was compromised.
 */
export function rotateRefreshToken(
  db: DB,
  rawToken: string
): { userId: string; accessToken: string; refreshToken: string } | null {
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare("SELECT * FROM refresh_tokens WHERE token_hash = ?")
    .get(tokenHash) as RefreshTokenRow | undefined;
  if (!row) return null;

  if (row.revoked_at !== null) {
    db.prepare("UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(
      new Date().toISOString(),
      row.user_id
    );
    return null;
  }
  if (new Date(row.expires_at).getTime() < Date.now()) return null;

  db.prepare("UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), row.id);
  const { rawToken: newRawToken } = issueRefreshToken(db, row.user_id);
  return {
    userId: row.user_id,
    accessToken: signAccessToken(row.user_id),
    refreshToken: newRawToken,
  };
}

export function revokeRefreshToken(db: DB, rawToken: string): void {
  db.prepare("UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL").run(
    new Date().toISOString(),
    hashToken(rawToken)
  );
}

export interface AuthedRequest extends Request {
  userId?: string;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "missing bearer token" });
    return;
  }
  const claims = verifyAccessToken(header.slice("Bearer ".length));
  if (!claims) {
    res.status(401).json({ error: "invalid or expired access token" });
    return;
  }
  req.userId = claims.userId;
  next();
}
