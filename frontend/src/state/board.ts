import { create } from "zustand";
import type { BoardDetail, Card, List } from "../types";

interface BoardState {
  board: BoardDetail | null;
  setBoard: (board: BoardDetail) => void;
  upsertList: (list: List & { cards?: Card[] }) => void;
  removeList: (listId: string) => void;
  upsertCard: (card: Card) => void;
  removeCard: (cardId: string) => void;
}

function sortByPosition<T extends { position: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
}

/**
 * Every mutation here is applied as an idempotent upsert-by-id, which is
 * what lets the same handlers serve both the optimistic local update (from
 * the component that made the API call) and the realtime broadcast echo of
 * that exact same change arriving over the socket a moment later -- applying
 * it twice is a no-op, not a duplicate.
 */
export const useBoardStore = create<BoardState>((set) => ({
  board: null,
  setBoard: (board) => set({ board }),

  upsertList: (list) =>
    set((state) => {
      if (!state.board) return state;
      const existing = state.board.lists.find((l) => l.id === list.id);
      const lists = existing
        ? state.board.lists.map((l) => (l.id === list.id ? { ...l, ...list, cards: l.cards } : l))
        : [...state.board.lists, { ...list, cards: list.cards ?? [] }];
      return { board: { ...state.board, lists: sortByPosition(lists) } };
    }),

  removeList: (listId) =>
    set((state) => (state.board ? { board: { ...state.board, lists: state.board.lists.filter((l) => l.id !== listId) } } : state)),

  upsertCard: (card) =>
    set((state) => {
      if (!state.board) return state;
      const lists = state.board.lists.map((list) => ({ ...list, cards: list.cards.filter((c) => c.id !== card.id) }));
      const targetIndex = lists.findIndex((l) => l.id === card.listId);
      if (targetIndex === -1) return { board: { ...state.board, lists } };
      lists[targetIndex] = { ...lists[targetIndex], cards: sortByPosition([...lists[targetIndex].cards, card]) };
      return { board: { ...state.board, lists } };
    }),

  removeCard: (cardId) =>
    set((state) => {
      if (!state.board) return state;
      const lists = state.board.lists.map((list) => ({ ...list, cards: list.cards.filter((c) => c.id !== cardId) }));
      return { board: { ...state.board, lists } };
    }),
}));
