import { beforeEach, describe, expect, it } from "vitest";
import { useBoardStore } from "../src/state/board";
import type { BoardDetail, Card } from "../src/types";

function makeBoard(): BoardDetail {
  return {
    id: "board-1",
    ownerId: "user-1",
    title: "Board",
    createdAt: "2026-01-01T00:00:00.000Z",
    lists: [
      { id: "list-1", boardId: "board-1", title: "To Do", position: "a", cards: [] },
      { id: "list-2", boardId: "board-1", title: "Done", position: "b", cards: [] },
    ],
  };
}

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-1",
    listId: "list-1",
    title: "Task",
    description: "",
    position: "m",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  useBoardStore.setState({ board: null });
});

describe("upsertCard", () => {
  it("inserts a new card into its list", () => {
    useBoardStore.getState().setBoard(makeBoard());
    useBoardStore.getState().upsertCard(makeCard());
    expect(useBoardStore.getState().board!.lists[0].cards).toHaveLength(1);
    expect(useBoardStore.getState().board!.lists[1].cards).toHaveLength(0);
  });

  it("is idempotent -- applying the same card twice doesn't duplicate it", () => {
    useBoardStore.getState().setBoard(makeBoard());
    const card = makeCard();
    useBoardStore.getState().upsertCard(card);
    useBoardStore.getState().upsertCard(card);
    expect(useBoardStore.getState().board!.lists[0].cards).toHaveLength(1);
  });

  it("moves a card from one list to another on listId change", () => {
    useBoardStore.getState().setBoard(makeBoard());
    useBoardStore.getState().upsertCard(makeCard({ listId: "list-1" }));
    useBoardStore.getState().upsertCard(makeCard({ listId: "list-2" }));
    expect(useBoardStore.getState().board!.lists[0].cards).toHaveLength(0);
    expect(useBoardStore.getState().board!.lists[1].cards).toHaveLength(1);
  });

  it("sorts cards within a list by position", () => {
    useBoardStore.getState().setBoard(makeBoard());
    useBoardStore.getState().upsertCard(makeCard({ id: "c1", position: "c" }));
    useBoardStore.getState().upsertCard(makeCard({ id: "c2", position: "a" }));
    useBoardStore.getState().upsertCard(makeCard({ id: "c3", position: "b" }));
    const ids = useBoardStore.getState().board!.lists[0].cards.map((c) => c.id);
    expect(ids).toEqual(["c2", "c3", "c1"]);
  });

  it("is a no-op if no board is loaded", () => {
    useBoardStore.getState().upsertCard(makeCard());
    expect(useBoardStore.getState().board).toBeNull();
  });

  it("is a no-op if the target list doesn't exist on the board", () => {
    useBoardStore.getState().setBoard(makeBoard());
    useBoardStore.getState().upsertCard(makeCard({ listId: "ghost-list" }));
    const total = useBoardStore
      .getState()
      .board!.lists.reduce((sum, l) => sum + l.cards.length, 0);
    expect(total).toBe(0);
  });
});

describe("removeCard", () => {
  it("removes a card from whichever list holds it", () => {
    useBoardStore.getState().setBoard(makeBoard());
    useBoardStore.getState().upsertCard(makeCard({ id: "c1" }));
    useBoardStore.getState().removeCard("c1");
    expect(useBoardStore.getState().board!.lists[0].cards).toHaveLength(0);
  });

  it("is a no-op for an id that isn't present", () => {
    useBoardStore.getState().setBoard(makeBoard());
    expect(() => useBoardStore.getState().removeCard("ghost")).not.toThrow();
  });
});

describe("upsertList", () => {
  it("adds a brand-new list", () => {
    useBoardStore.getState().setBoard(makeBoard());
    useBoardStore.getState().upsertList({ id: "list-3", boardId: "board-1", title: "New", position: "z", cards: [] });
    expect(useBoardStore.getState().board!.lists).toHaveLength(3);
  });

  it("updates an existing list's title without touching its cards", () => {
    const board = makeBoard();
    board.lists[0].cards = [makeCard()];
    useBoardStore.getState().setBoard(board);
    useBoardStore.getState().upsertList({ id: "list-1", boardId: "board-1", title: "Renamed", position: "a" });
    const list = useBoardStore.getState().board!.lists.find((l) => l.id === "list-1")!;
    expect(list.title).toBe("Renamed");
    expect(list.cards).toHaveLength(1);
  });

  it("sorts lists by position", () => {
    useBoardStore.getState().setBoard(makeBoard());
    useBoardStore.getState().upsertList({ id: "list-0", boardId: "board-1", title: "First", position: "0", cards: [] });
    const ids = useBoardStore.getState().board!.lists.map((l) => l.id);
    expect(ids[0]).toBe("list-0");
  });
});

describe("removeList", () => {
  it("removes the list and its cards", () => {
    const board = makeBoard();
    board.lists[0].cards = [makeCard()];
    useBoardStore.getState().setBoard(board);
    useBoardStore.getState().removeList("list-1");
    expect(useBoardStore.getState().board!.lists).toHaveLength(1);
    expect(useBoardStore.getState().board!.lists.find((l) => l.id === "list-1")).toBeUndefined();
  });
});
