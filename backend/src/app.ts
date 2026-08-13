import cors from "cors";
import express, { type Express } from "express";
import type { Server as SocketIOServer } from "socket.io";
import { requireAuth } from "./auth.js";
import type { DB } from "./db.js";
import { authRouter } from "./routes/auth.js";
import { boardsRouter } from "./routes/boards.js";

export function createApp(db: DB, io: SocketIOServer): Express {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRouter(db));
  app.use("/api", requireAuth, boardsRouter(db, io));

  return app;
}
