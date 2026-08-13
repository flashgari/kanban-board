import { beforeEach, describe, expect, it } from "vitest";
import jwt from "jsonwebtoken";
import { openDb, type DB } from "../src/db.js";
import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  verifyAccessToken,
  issueRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
} from "../src/auth.js";

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";

let db: DB;
beforeEach(() => {
  db = openDb(":memory:");
  db.prepare("INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)").run(
    "user-1",
    "a@example.com",
    "irrelevant",
    new Date().toISOString()
  );
});

describe("password hashing", () => {
  it("round-trips correctly and rejects wrong passwords", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(await verifyPassword("correct horse battery staple", hash)).toBe(true);
    expect(await verifyPassword("wrong password", hash)).toBe(false);
  });
});

describe("access tokens", () => {
  it("round-trips a valid token", () => {
    const token = signAccessToken("user-1");
    expect(verifyAccessToken(token)).toEqual({ userId: "user-1" });
  });

  it("rejects a garbage token", () => {
    expect(verifyAccessToken("not.a.jwt")).toBeNull();
  });

  it("rejects a token signed with a different secret", () => {
    const forged = jwt.sign({ sub: "user-1" }, "wrong-secret");
    expect(verifyAccessToken(forged)).toBeNull();
  });
});

describe("refresh token rotation", () => {
  it("issues a token that can be rotated for a fresh pair", () => {
    const { rawToken } = issueRefreshToken(db, "user-1");
    const result = rotateRefreshToken(db, rawToken);
    expect(result).not.toBeNull();
    expect(result!.userId).toBe("user-1");
    expect(verifyAccessToken(result!.accessToken)).toEqual({ userId: "user-1" });
    expect(result!.refreshToken).not.toBe(rawToken);
  });

  it("cannot be redeemed twice (rotation invalidates the old token)", () => {
    const { rawToken } = issueRefreshToken(db, "user-1");
    const first = rotateRefreshToken(db, rawToken);
    expect(first).not.toBeNull();
    const second = rotateRefreshToken(db, rawToken);
    expect(second).toBeNull();
  });

  it("detects reuse of a revoked token and revokes the whole family", () => {
    const { rawToken } = issueRefreshToken(db, "user-1");
    const first = rotateRefreshToken(db, rawToken)!;
    // Legitimate client rotated past `rawToken`; an attacker now replays it.
    const replay = rotateRefreshToken(db, rawToken);
    expect(replay).toBeNull();
    // The defensive response should have revoked the token the legitimate
    // client just received too, forcing a re-login.
    const legitimateReuse = rotateRefreshToken(db, first.refreshToken);
    expect(legitimateReuse).toBeNull();
  });

  it("rejects an unknown token", () => {
    expect(rotateRefreshToken(db, "not-a-real-token")).toBeNull();
  });

  it("rejects an expired token", () => {
    const { rawToken } = issueRefreshToken(db, "user-1");
    db.prepare("UPDATE refresh_tokens SET expires_at = ? WHERE token_hash IS NOT NULL").run(
      new Date(Date.now() - 1000).toISOString()
    );
    expect(rotateRefreshToken(db, rawToken)).toBeNull();
  });

  it("revokeRefreshToken makes the token unusable", () => {
    const { rawToken } = issueRefreshToken(db, "user-1");
    revokeRefreshToken(db, rawToken);
    expect(rotateRefreshToken(db, rawToken)).toBeNull();
  });
});
