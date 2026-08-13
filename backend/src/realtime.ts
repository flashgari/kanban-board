import type { Server as HTTPServer } from "node:http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { verifyAccessToken } from "./auth.js";
import type { DB } from "./db.js";

export function roomForBoard(boardId: string): string {
  return `board:${boardId}`;
}

/** Every REST mutation broadcasts through this so all clients viewing the
 * same board (including the author's own other tabs) converge on the same
 * state -- the client applies broadcasts as idempotent upserts-by-id, so
 * there's no special-casing needed for "is this my own change echoing
 * back." */
export function broadcast(io: SocketIOServer, boardId: string, event: string, payload: unknown): void {
  io.to(roomForBoard(boardId)).emit(event, payload);
}

export function createSocketServer(httpServer: HTTPServer, db: DB): SocketIOServer {
  const io = new SocketIOServer(httpServer, { cors: { origin: "*" } });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== "string") {
      next(new Error("unauthorized"));
      return;
    }
    const claims = verifyAccessToken(token);
    if (!claims) {
      next(new Error("unauthorized"));
      return;
    }
    socket.data.userId = claims.userId;
    next();
  });

  io.on("connection", (socket: Socket) => {
    socket.on("join_board", (boardId: unknown) => {
      if (typeof boardId !== "string") return;
      const board = db.prepare("SELECT owner_id FROM boards WHERE id = ?").get(boardId) as
        | { owner_id: string }
        | undefined;
      // A board that doesn't exist, or belongs to someone else, is a silent
      // no-op rather than an error -- this is a best-effort realtime channel
      // layered on top of REST, which is the actual source of truth and
      // authority for every mutation.
      if (!board || board.owner_id !== socket.data.userId) return;
      socket.join(roomForBoard(boardId));
    });

    socket.on("leave_board", (boardId: unknown) => {
      if (typeof boardId === "string") socket.leave(roomForBoard(boardId));
    });
  });

  return io;
}
