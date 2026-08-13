import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { Server as SocketIOServer } from "socket.io";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import { openDb, type DB } from "../src/db.js";

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";

let db: DB;
let app: Express;

beforeEach(() => {
  db = openDb(":memory:");
  const io = new SocketIOServer(); // standalone, not attached to any http server -- fine for emit-only in these tests
  app = createApp(db, io);
});

async function signUp(email = "a@example.com", password = "password123"): Promise<{ accessToken: string }> {
  const res = await request(app).post("/api/auth/signup").send({ email, password });
  expect(res.status).toBe(201);
  return { accessToken: res.body.accessToken };
}

describe("auth requirement", () => {
  it("rejects board access without a token", async () => {
    const res = await request(app).get("/api/boards");
    expect(res.status).toBe(401);
  });

  it("rejects a garbage token", async () => {
    const res = await request(app).get("/api/boards").set("Authorization", "Bearer garbage");
    expect(res.status).toBe(401);
  });
});

describe("boards", () => {
  it("creates and lists boards scoped to the authenticated user", async () => {
    const { accessToken } = await signUp();
    const create = await request(app)
      .post("/api/boards")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ title: "My Board" });
    expect(create.status).toBe(201);
    expect(create.body.board.title).toBe("My Board");

    const list = await request(app).get("/api/boards").set("Authorization", `Bearer ${accessToken}`);
    expect(list.body.boards).toHaveLength(1);
    expect(list.body.boards[0].id).toBe(create.body.board.id);
  });

  it("rejects an empty title", async () => {
    const { accessToken } = await signUp();
    const res = await request(app)
      .post("/api/boards")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ title: "" });
    expect(res.status).toBe(400);
  });

  it("404s for a board owned by another user", async () => {
    const owner = await signUp("owner@example.com");
    const other = await signUp("other@example.com");
    const board = await request(app)
      .post("/api/boards")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .send({ title: "Private" });

    const res = await request(app)
      .get(`/api/boards/${board.body.board.id}`)
      .set("Authorization", `Bearer ${other.accessToken}`);
    expect(res.status).toBe(404);
  });

  it("404s for a nonexistent board", async () => {
    const { accessToken } = await signUp();
    const res = await request(app).get("/api/boards/does-not-exist").set("Authorization", `Bearer ${accessToken}`);
    expect(res.status).toBe(404);
  });

  it("deleting a board cascades to its lists and cards", async () => {
    const { accessToken } = await signUp();
    const auth = { Authorization: `Bearer ${accessToken}` };
    const board = await request(app).post("/api/boards").set(auth).send({ title: "B" });
    const list = await request(app)
      .post(`/api/boards/${board.body.board.id}/lists`)
      .set(auth)
      .send({ title: "To Do" });
    await request(app).post(`/api/lists/${list.body.list.id}/cards`).set(auth).send({ title: "Card" });

    const del = await request(app).delete(`/api/boards/${board.body.board.id}`).set(auth);
    expect(del.status).toBe(204);

    const row = db.prepare("SELECT COUNT(*) as n FROM cards").get() as { n: number };
    expect(row.n).toBe(0);
  });
});

describe("lists and cards", () => {
  async function setupBoard() {
    const { accessToken } = await signUp();
    const auth = { Authorization: `Bearer ${accessToken}` };
    const board = await request(app).post("/api/boards").set(auth).send({ title: "Board" });
    return { auth, boardId: board.body.board.id as string };
  }

  it("creates lists in append order and reflects them in board detail", async () => {
    const { auth, boardId } = await setupBoard();
    const l1 = await request(app).post(`/api/boards/${boardId}/lists`).set(auth).send({ title: "To Do" });
    const l2 = await request(app).post(`/api/boards/${boardId}/lists`).set(auth).send({ title: "Done" });
    expect(l1.body.list.position < l2.body.list.position).toBe(true);

    const detail = await request(app).get(`/api/boards/${boardId}`).set(auth);
    expect(detail.body.board.lists.map((l: { title: string }) => l.title)).toEqual(["To Do", "Done"]);
  });

  it("creates cards in append order within a list", async () => {
    const { auth, boardId } = await setupBoard();
    const list = await request(app).post(`/api/boards/${boardId}/lists`).set(auth).send({ title: "To Do" });
    const listId = list.body.list.id;
    await request(app).post(`/api/lists/${listId}/cards`).set(auth).send({ title: "First" });
    await request(app).post(`/api/lists/${listId}/cards`).set(auth).send({ title: "Second" });
    await request(app).post(`/api/lists/${listId}/cards`).set(auth).send({ title: "Third" });

    const detail = await request(app).get(`/api/boards/${boardId}`).set(auth);
    expect(detail.body.board.lists[0].cards.map((c: { title: string }) => c.title)).toEqual([
      "First",
      "Second",
      "Third",
    ]);
  });

  it("reorders a card to the front of its list via beforeId/afterId", async () => {
    const { auth, boardId } = await setupBoard();
    const list = await request(app).post(`/api/boards/${boardId}/lists`).set(auth).send({ title: "To Do" });
    const listId = list.body.list.id;
    const a = await request(app).post(`/api/lists/${listId}/cards`).set(auth).send({ title: "A" });
    const b = await request(app).post(`/api/lists/${listId}/cards`).set(auth).send({ title: "B" });
    const c = await request(app).post(`/api/lists/${listId}/cards`).set(auth).send({ title: "C" });

    // Move C to the very front: nothing before it, A comes after it.
    const move = await request(app)
      .patch(`/api/cards/${c.body.card.id}`)
      .set(auth)
      .send({ beforeId: null, afterId: a.body.card.id });
    expect(move.status).toBe(200);

    const detail = await request(app).get(`/api/boards/${boardId}`).set(auth);
    expect(detail.body.board.lists[0].cards.map((card: { title: string }) => card.title)).toEqual(["C", "A", "B"]);
  });

  it("moves a card to a different list", async () => {
    const { auth, boardId } = await setupBoard();
    const todo = await request(app).post(`/api/boards/${boardId}/lists`).set(auth).send({ title: "To Do" });
    const done = await request(app).post(`/api/boards/${boardId}/lists`).set(auth).send({ title: "Done" });
    const card = await request(app)
      .post(`/api/lists/${todo.body.list.id}/cards`)
      .set(auth)
      .send({ title: "Task" });

    const move = await request(app)
      .patch(`/api/cards/${card.body.card.id}`)
      .set(auth)
      .send({ listId: done.body.list.id });
    expect(move.status).toBe(200);
    expect(move.body.card.listId).toBe(done.body.list.id);

    const detail = await request(app).get(`/api/boards/${boardId}`).set(auth);
    expect(detail.body.board.lists[0].cards).toHaveLength(0);
    expect(detail.body.board.lists[1].cards).toHaveLength(1);
  });

  it("rejects moving a card to a list on a different board", async () => {
    const { auth, boardId } = await setupBoard();
    const otherBoard = await request(app).post("/api/boards").set(auth).send({ title: "Other" });
    const listHere = await request(app).post(`/api/boards/${boardId}/lists`).set(auth).send({ title: "L" });
    const listThere = await request(app)
      .post(`/api/boards/${otherBoard.body.board.id}/lists`)
      .set(auth)
      .send({ title: "L2" });
    const card = await request(app).post(`/api/lists/${listHere.body.list.id}/cards`).set(auth).send({ title: "X" });

    const move = await request(app)
      .patch(`/api/cards/${card.body.card.id}`)
      .set(auth)
      .send({ listId: listThere.body.list.id });
    expect(move.status).toBe(400);
  });

  it("edits card title and description without affecting position", async () => {
    const { auth, boardId } = await setupBoard();
    const list = await request(app).post(`/api/boards/${boardId}/lists`).set(auth).send({ title: "L" });
    const card = await request(app).post(`/api/lists/${list.body.list.id}/cards`).set(auth).send({ title: "Old" });

    const edit = await request(app)
      .patch(`/api/cards/${card.body.card.id}`)
      .set(auth)
      .send({ title: "New", description: "details" });
    expect(edit.body.card.title).toBe("New");
    expect(edit.body.card.description).toBe("details");
    expect(edit.body.card.position).toBe(card.body.card.position);
  });

  it("deletes a card", async () => {
    const { auth, boardId } = await setupBoard();
    const list = await request(app).post(`/api/boards/${boardId}/lists`).set(auth).send({ title: "L" });
    const card = await request(app).post(`/api/lists/${list.body.list.id}/cards`).set(auth).send({ title: "X" });

    const del = await request(app).delete(`/api/cards/${card.body.card.id}`).set(auth);
    expect(del.status).toBe(204);

    const detail = await request(app).get(`/api/boards/${boardId}`).set(auth);
    expect(detail.body.board.lists[0].cards).toHaveLength(0);
  });

  it("rejects creating a card in a list you don't own", async () => {
    const mine = await setupBoard();
    const other = await signUp("other2@example.com");
    const list = await request(app)
      .post(`/api/boards/${mine.boardId}/lists`)
      .set(mine.auth)
      .send({ title: "L" });

    const res = await request(app)
      .post(`/api/lists/${list.body.list.id}/cards`)
      .set({ Authorization: `Bearer ${other.accessToken}` })
      .send({ title: "Sneaky" });
    expect(res.status).toBe(404);
  });
});
