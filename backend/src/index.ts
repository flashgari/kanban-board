import "dotenv/config";
import http from "node:http";
import { createApp } from "./app.js";
import { openDb } from "./db.js";
import { createSocketServer } from "./realtime.js";

const PORT = Number(process.env.PORT ?? 4000);
const DB_PATH = process.env.DB_PATH ?? "./data/kanban.db";

if (!process.env.JWT_SECRET) {
  console.error("JWT_SECRET is not set. Copy .env.example to .env and fill it in.");
  process.exit(1);
}

const db = openDb(DB_PATH);
const httpServer = http.createServer();
const io = createSocketServer(httpServer, db);
const app = createApp(db, io);
httpServer.on("request", app);

httpServer.listen(PORT, () => {
  console.log(`kanban-board backend listening on http://localhost:${PORT}`);
});
