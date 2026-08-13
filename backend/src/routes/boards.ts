import crypto from "node:crypto";
import { Router, type Response } from "express";
import type { Server as SocketIOServer } from "socket.io";
import { z } from "zod";
import type { DB } from "../db.js";
import { generateKeyBetween } from "../fractionalIndex.js";
import { broadcast } from "../realtime.js";
import type { AuthedRequest } from "../auth.js";
import type { Board, BoardDetail, Card, List } from "../types.js";

interface BoardRow {
  id: string;
  owner_id: string;
  title: string;
  created_at: string;
}
interface ListRow {
  id: string;
  board_id: string;
  title: string;
  position: string;
  created_at: string;
}
interface CardRow {
  id: string;
  list_id: string;
  title: string;
  description: string;
  position: string;
  created_at: string;
  updated_at: string;
}

const toBoard = (row: BoardRow): Board => ({
  id: row.id,
  ownerId: row.owner_id,
  title: row.title,
  createdAt: row.created_at,
});
const toList = (row: ListRow): List => ({
  id: row.id,
  boardId: row.board_id,
  title: row.title,
  position: row.position,
  createdAt: row.created_at,
});
const toCard = (row: CardRow): Card => ({
  id: row.id,
  listId: row.list_id,
  title: row.title,
  description: row.description,
  position: row.position,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

function findOwnedBoard(db: DB, boardId: string, userId: string): BoardRow | null {
  const row = db.prepare("SELECT * FROM boards WHERE id = ?").get(boardId) as BoardRow | undefined;
  if (!row || row.owner_id !== userId) return null;
  return row;
}

/** Resolves a list to its board, but only if that board belongs to `userId`. */
function findOwnedListAndBoard(
  db: DB,
  listId: string,
  userId: string
): { list: ListRow; board: BoardRow } | null {
  const list = db.prepare("SELECT * FROM lists WHERE id = ?").get(listId) as ListRow | undefined;
  if (!list) return null;
  const board = findOwnedBoard(db, list.board_id, userId);
  if (!board) return null;
  return { list, board };
}

function findOwnedCardListAndBoard(
  db: DB,
  cardId: string,
  userId: string
): { card: CardRow; list: ListRow; board: BoardRow } | null {
  const card = db.prepare("SELECT * FROM cards WHERE id = ?").get(cardId) as CardRow | undefined;
  if (!card) return null;
  const found = findOwnedListAndBoard(db, card.list_id, userId);
  if (!found) return null;
  return { card, ...found };
}

function notFound(res: Response): void {
  res.status(404).json({ error: "not found" });
}

const createBoardSchema = z.object({ title: z.string().trim().min(1).max(200) });
const createListSchema = z.object({ title: z.string().trim().min(1).max(200) });
const updateListSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  beforeId: z.string().nullable().optional(),
  afterId: z.string().nullable().optional(),
});
const createCardSchema = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(10_000).optional(),
});
const updateCardSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().max(10_000).optional(),
  listId: z.string().optional(),
  beforeId: z.string().nullable().optional(),
  afterId: z.string().nullable().optional(),
});

/**
 * Resolves a requested (beforeId, afterId) pair -- the items the client
 * says should end up immediately before/after the moved row -- into the
 * actual fractional-index bounds to generate a new position within, by
 * looking up their current `position` values. Falls back to "start" / "end"
 * of the given scope when an id is omitted.
 */
function resolveNewPosition(
  db: DB,
  table: "lists" | "cards",
  scopeColumn: "board_id" | "list_id",
  scopeId: string,
  beforeId: string | null | undefined,
  afterId: string | null | undefined
): string {
  const lower =
    beforeId != null
      ? ((db.prepare(`SELECT position FROM ${table} WHERE id = ?`).get(beforeId) as
          | { position: string }
          | undefined)?.position ?? null)
      : null;
  const upper =
    afterId != null
      ? ((db.prepare(`SELECT position FROM ${table} WHERE id = ?`).get(afterId) as
          | { position: string }
          | undefined)?.position ?? null)
      : null;
  return generateKeyBetween(lower, upper);
}

function endPosition(db: DB, table: "lists" | "cards", scopeColumn: "board_id" | "list_id", scopeId: string): string {
  const last = db
    .prepare(`SELECT position FROM ${table} WHERE ${scopeColumn} = ? ORDER BY position DESC LIMIT 1`)
    .get(scopeId) as { position: string } | undefined;
  return generateKeyBetween(last?.position ?? null, null);
}

export function boardsRouter(db: DB, io: SocketIOServer): Router {
  const router = Router();

  router.get("/boards", (req: AuthedRequest, res) => {
    const rows = db
      .prepare("SELECT * FROM boards WHERE owner_id = ? ORDER BY created_at DESC")
      .all(req.userId) as BoardRow[];
    res.json({ boards: rows.map(toBoard) });
  });

  router.post("/boards", (req: AuthedRequest, res) => {
    const parsed = createBoardSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "invalid request" });
      return;
    }
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare("INSERT INTO boards (id, owner_id, title, created_at) VALUES (?, ?, ?, ?)").run(
      id,
      req.userId,
      parsed.data.title,
      createdAt
    );
    res.status(201).json({ board: toBoard({ id, owner_id: req.userId!, title: parsed.data.title, created_at: createdAt }) });
  });

  router.get("/boards/:boardId", (req: AuthedRequest, res) => {
    const board = findOwnedBoard(db, req.params.boardId as string, req.userId!);
    if (!board) return notFound(res);

    const lists = db
      .prepare("SELECT * FROM lists WHERE board_id = ? ORDER BY position ASC")
      .all(board.id) as ListRow[];
    const cards = db
      .prepare(
        `SELECT cards.* FROM cards JOIN lists ON cards.list_id = lists.id WHERE lists.board_id = ? ORDER BY cards.position ASC`
      )
      .all(board.id) as CardRow[];

    const cardsByList = new Map<string, Card[]>();
    for (const card of cards) {
      const list = cardsByList.get(card.list_id) ?? [];
      list.push(toCard(card));
      cardsByList.set(card.list_id, list);
    }

    const detail: BoardDetail = {
      ...toBoard(board),
      lists: lists.map((list) => ({ ...toList(list), cards: cardsByList.get(list.id) ?? [] })),
    };
    res.json({ board: detail });
  });

  router.delete("/boards/:boardId", (req: AuthedRequest, res) => {
    const board = findOwnedBoard(db, req.params.boardId as string, req.userId!);
    if (!board) return notFound(res);
    db.prepare("DELETE FROM boards WHERE id = ?").run(board.id);
    res.status(204).end();
  });

  router.post("/boards/:boardId/lists", (req: AuthedRequest, res) => {
    const board = findOwnedBoard(db, req.params.boardId as string, req.userId!);
    if (!board) return notFound(res);
    const parsed = createListSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "invalid request" });
      return;
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const position = endPosition(db, "lists", "board_id", board.id);
    db.prepare(
      "INSERT INTO lists (id, board_id, title, position, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run(id, board.id, parsed.data.title, position, createdAt);

    const list = toList({ id, board_id: board.id, title: parsed.data.title, position, created_at: createdAt });
    broadcast(io, board.id, "list:created", { list: { ...list, cards: [] } });
    res.status(201).json({ list });
  });

  router.patch("/lists/:listId", (req: AuthedRequest, res) => {
    const found = findOwnedListAndBoard(db, req.params.listId as string, req.userId!);
    if (!found) return notFound(res);
    const parsed = updateListSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "invalid request" });
      return;
    }

    const { list, board } = found;
    const title = parsed.data.title ?? list.title;
    const position =
      parsed.data.beforeId !== undefined || parsed.data.afterId !== undefined
        ? resolveNewPosition(db, "lists", "board_id", board.id, parsed.data.beforeId, parsed.data.afterId)
        : list.position;

    db.prepare("UPDATE lists SET title = ?, position = ? WHERE id = ?").run(title, position, list.id);
    const updated = toList({ ...list, title, position });
    broadcast(io, board.id, "list:updated", { list: updated });
    res.json({ list: updated });
  });

  router.delete("/lists/:listId", (req: AuthedRequest, res) => {
    const found = findOwnedListAndBoard(db, req.params.listId as string, req.userId!);
    if (!found) return notFound(res);
    db.prepare("DELETE FROM lists WHERE id = ?").run(found.list.id);
    broadcast(io, found.board.id, "list:deleted", { listId: found.list.id });
    res.status(204).end();
  });

  router.post("/lists/:listId/cards", (req: AuthedRequest, res) => {
    const found = findOwnedListAndBoard(db, req.params.listId as string, req.userId!);
    if (!found) return notFound(res);
    const parsed = createCardSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "invalid request" });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const position = endPosition(db, "cards", "list_id", found.list.id);
    const description = parsed.data.description ?? "";
    db.prepare(
      "INSERT INTO cards (id, list_id, title, description, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(id, found.list.id, parsed.data.title, description, position, now, now);

    const card = toCard({
      id,
      list_id: found.list.id,
      title: parsed.data.title,
      description,
      position,
      created_at: now,
      updated_at: now,
    });
    broadcast(io, found.board.id, "card:created", { card });
    res.status(201).json({ card });
  });

  router.patch("/cards/:cardId", (req: AuthedRequest, res) => {
    const found = findOwnedCardListAndBoard(db, req.params.cardId as string, req.userId!);
    if (!found) return notFound(res);
    const parsed = updateCardSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "invalid request" });
      return;
    }

    const { card, board } = found;
    let targetListId = card.list_id;
    if (parsed.data.listId !== undefined && parsed.data.listId !== card.list_id) {
      const targetList = findOwnedListAndBoard(db, parsed.data.listId, req.userId!);
      if (!targetList || targetList.board.id !== board.id) {
        res.status(400).json({ error: "target list not found on this board" });
        return;
      }
      targetListId = targetList.list.id;
    }

    const title = parsed.data.title ?? card.title;
    const description = parsed.data.description ?? card.description;
    const isMoving = parsed.data.beforeId !== undefined || parsed.data.afterId !== undefined;
    const position = isMoving
      ? resolveNewPosition(db, "cards", "list_id", targetListId, parsed.data.beforeId, parsed.data.afterId)
      : targetListId === card.list_id
        ? card.position
        : endPosition(db, "cards", "list_id", targetListId); // moved to a new list with no explicit position: append

    const updatedAt = new Date().toISOString();
    db.prepare(
      "UPDATE cards SET title = ?, description = ?, list_id = ?, position = ?, updated_at = ? WHERE id = ?"
    ).run(title, description, targetListId, position, updatedAt, card.id);

    const updated = toCard({
      ...card,
      title,
      description,
      list_id: targetListId,
      position,
      updated_at: updatedAt,
    });
    broadcast(io, board.id, "card:updated", { card: updated });
    res.json({ card: updated });
  });

  router.delete("/cards/:cardId", (req: AuthedRequest, res) => {
    const found = findOwnedCardListAndBoard(db, req.params.cardId as string, req.userId!);
    if (!found) return notFound(res);
    db.prepare("DELETE FROM cards WHERE id = ?").run(found.card.id);
    broadcast(io, found.board.id, "card:deleted", { cardId: found.card.id });
    res.status(204).end();
  });

  return router;
}
