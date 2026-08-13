import { afterEach, beforeEach, describe, expect, it } from "vitest";
import http from "node:http";
import request from "supertest";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { Server as SocketIOServer } from "socket.io";
import { createApp } from "../src/app.js";
import { openDb, type DB } from "../src/db.js";
import { createSocketServer } from "../src/realtime.js";

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";

let db: DB;
let httpServer: http.Server;
let io: SocketIOServer;
let baseUrl: string;

beforeEach(async () => {
  db = openDb(":memory:");
  httpServer = http.createServer();
  io = createSocketServer(httpServer, db);
  const app = createApp(db, io);
  httpServer.on("request", app);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const address = httpServer.address();
  const port = typeof address === "object" && address ? address.port : 0;
  baseUrl = `http://localhost:${port}`;
});

afterEach(async () => {
  io.close();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
});

function connect(token: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, { auth: { token }, transports: ["websocket"] });
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", reject);
  });
}

describe("realtime broadcast", () => {
  it("rejects a connection with no token", async () => {
    const socket = ioClient(baseUrl, { transports: ["websocket"] });
    const error = await new Promise<Error>((resolve) => socket.on("connect_error", resolve));
    expect(error).toBeDefined();
    socket.close();
  });

  it("broadcasts card:created to everyone who joined the board room", async () => {
    const app = request(baseUrl);
    const signup = await app.post("/api/auth/signup").send({ email: "a@example.com", password: "password123" });
    const token = signup.body.accessToken as string;
    const board = await app
      .post("/api/boards")
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "B" });
    const list = await app
      .post(`/api/boards/${board.body.board.id}/lists`)
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "L" });

    const socketA = await connect(token);
    const socketB = await connect(token);
    socketA.emit("join_board", board.body.board.id);
    socketB.emit("join_board", board.body.board.id);
    await new Promise((resolve) => setTimeout(resolve, 50)); // let joins land

    const receivedOnB = new Promise((resolve) => socketB.once("card:created", resolve));

    await app
      .post(`/api/lists/${list.body.list.id}/cards`)
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "New Card" });

    const event = (await receivedOnB) as { card: { title: string } };
    expect(event.card.title).toBe("New Card");

    socketA.close();
    socketB.close();
  });

  it("does not deliver events to a client that never joined the board", async () => {
    const app = request(baseUrl);
    const signup = await app.post("/api/auth/signup").send({ email: "b@example.com", password: "password123" });
    const token = signup.body.accessToken as string;
    const board = await app.post("/api/boards").set("Authorization", `Bearer ${token}`).send({ title: "B" });
    const list = await app
      .post(`/api/boards/${board.body.board.id}/lists`)
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "L" });

    const socket = await connect(token); // never joins the board room
    let received = false;
    socket.on("card:created", () => {
      received = true;
    });

    await app
      .post(`/api/lists/${list.body.list.id}/cards`)
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "New Card" });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(received).toBe(false);
    socket.close();
  });

  it("silently ignores join_board for a board you don't own", async () => {
    const app = request(baseUrl);
    const owner = await app.post("/api/auth/signup").send({ email: "owner@example.com", password: "password123" });
    const other = await app.post("/api/auth/signup").send({ email: "other@example.com", password: "password123" });
    const board = await app
      .post("/api/boards")
      .set("Authorization", `Bearer ${owner.body.accessToken}`)
      .send({ title: "Private" });
    const list = await app
      .post(`/api/boards/${board.body.board.id}/lists`)
      .set("Authorization", `Bearer ${owner.body.accessToken}`)
      .send({ title: "L" });

    const intruder = await connect(other.body.accessToken);
    let received = false;
    intruder.on("card:created", () => {
      received = true;
    });
    intruder.emit("join_board", board.body.board.id);
    await new Promise((resolve) => setTimeout(resolve, 50));

    await app
      .post(`/api/lists/${list.body.list.id}/cards`)
      .set("Authorization", `Bearer ${owner.body.accessToken}`)
      .send({ title: "Secret Card" });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(received).toBe(false);
    intruder.close();
  });
});
