import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import {
  hashPassword,
  issueRefreshToken,
  revokeRefreshToken,
  rotateRefreshToken,
  signAccessToken,
  verifyPassword,
} from "../auth.js";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, "password must be at least 8 characters"),
});

export function authRouter(db: DB): Router {
  const router = Router();

  router.post("/signup", async (req, res) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "invalid request" });
      return;
    }
    const { email, password } = parsed.data;
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) {
      res.status(409).json({ error: "email already registered" });
      return;
    }

    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    db.prepare(
      "INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)"
    ).run(id, email, passwordHash, new Date().toISOString());

    const accessToken = signAccessToken(id);
    const { rawToken: refreshToken } = issueRefreshToken(db, id);
    res.status(201).json({ user: { id, email }, accessToken, refreshToken });
  });

  router.post("/login", async (req, res) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "invalid request" });
      return;
    }
    const { email, password } = parsed.data;
    const user = db
      .prepare("SELECT id, email, password_hash FROM users WHERE email = ?")
      .get(email) as { id: string; email: string; password_hash: string } | undefined;

    if (!user || !(await verifyPassword(password, user.password_hash))) {
      res.status(401).json({ error: "invalid email or password" });
      return;
    }

    const accessToken = signAccessToken(user.id);
    const { rawToken: refreshToken } = issueRefreshToken(db, user.id);
    res.json({ user: { id: user.id, email: user.email }, accessToken, refreshToken });
  });

  router.post("/refresh", (req, res) => {
    const refreshToken = req.body?.refreshToken;
    if (typeof refreshToken !== "string") {
      res.status(400).json({ error: "refreshToken is required" });
      return;
    }
    const result = rotateRefreshToken(db, refreshToken);
    if (!result) {
      res.status(401).json({ error: "invalid or expired refresh token" });
      return;
    }
    res.json({ accessToken: result.accessToken, refreshToken: result.refreshToken });
  });

  router.post("/logout", (req, res) => {
    const refreshToken = req.body?.refreshToken;
    if (typeof refreshToken === "string") revokeRefreshToken(db, refreshToken);
    res.status(204).end();
  });

  return router;
}
