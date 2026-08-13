import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import type { Socket } from "socket.io-client";
import { api } from "../api";
import { createBoardSocket } from "../socket";
import { useBoardStore } from "../state/board";
import type { Card } from "../types";
import { List } from "../components/List";
import { CardItem } from "../components/CardItem";
import { computeMovePatch, findContainer, moveAcrossContainers, reorderWithinContainer, type Columns } from "../dndLogic";

export function BoardView() {
  const { boardId } = useParams<{ boardId: string }>();
  const navigate = useNavigate();
  const board = useBoardStore((s) => s.board);
  const setBoard = useBoardStore((s) => s.setBoard);
  const upsertList = useBoardStore((s) => s.upsertList);
  const removeList = useBoardStore((s) => s.removeList);
  const upsertCard = useBoardStore((s) => s.upsertCard);
  const removeCard = useBoardStore((s) => s.removeCard);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addingList, setAddingList] = useState(false);
  const [newListTitle, setNewListTitle] = useState("");
  const [columns, setColumns] = useState<Columns>({});
  const [isDragging, setIsDragging] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  useEffect(() => {
    if (!boardId) return;
    let cancelled = false;
    setLoading(true);
    api
      .getBoard(boardId)
      .then(({ board }) => {
        if (!cancelled) setBoard(board);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "failed to load board");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [boardId, setBoard]);

  useEffect(() => {
    if (!boardId) return;
    const socket: Socket = createBoardSocket();
    socket.on("connect", () => socket.emit("join_board", boardId));
    socket.on("list:created", ({ list }) => upsertList(list));
    socket.on("list:updated", ({ list }) => upsertList(list));
    socket.on("list:deleted", ({ listId }) => removeList(listId));
    socket.on("card:created", ({ card }) => upsertCard(card));
    socket.on("card:updated", ({ card }) => upsertCard(card));
    socket.on("card:deleted", ({ cardId }) => removeCard(cardId));
    return () => {
      socket.emit("leave_board", boardId);
      socket.disconnect();
    };
  }, [boardId, upsertList, removeList, upsertCard, removeCard]);

  // Mirror the store's authoritative board into a plain id-array-per-list
  // shape that's cheap to splice during drag-and-drop, re-synced whenever
  // the board changes AND we're not mid-drag (so a WS echo of our own
  // optimistic update doesn't fight the in-progress drag).
  useEffect(() => {
    if (isDragging || !board) return;
    const next: Columns = {};
    for (const list of board.lists) next[list.id] = list.cards.map((c) => c.id);
    setColumns(next);
  }, [board, isDragging]);

  const cardsById = useMemo(() => {
    const map = new Map<string, Card>();
    for (const list of board?.lists ?? []) for (const card of list.cards) map.set(card.id, card);
    return map;
  }, [board]);

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
    setIsDragging(true);
  }

  function handleDragOver(event: DragOverEvent) {
    const { active, over } = event;
    if (!over) return;
    setColumns((prev) => moveAcrossContainers(prev, String(active.id), String(over.id)));
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    setIsDragging(false);
    setActiveId(null);
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);
    const container = findContainer(columns, overId);
    const finalColumns = container
      ? { ...columns, [container]: reorderWithinContainer(columns[container], activeId, overId) }
      : columns;
    if (finalColumns !== columns) setColumns(finalColumns);

    const card = cardsById.get(activeId);
    if (!card || !boardId) return;
    const patch = computeMovePatch(finalColumns, activeId, card.listId);
    if (!patch) return;

    api
      .updateCard(card.id, patch)
      .then(({ card: updated }) => upsertCard(updated))
      .catch(() => resyncFromServer());
  }

  async function handleAddList(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newListTitle.trim();
    if (!trimmed || !boardId) return;
    const { list } = await api.createList(boardId, trimmed);
    upsertList({ ...list, cards: [] } as never);
    setNewListTitle("");
    setAddingList(false);
  }

  async function handleAddCard(listId: string, title: string) {
    const { card } = await api.createCard(listId, title);
    upsertCard(card);
  }

  async function resyncFromServer() {
    if (!boardId) return;
    const { board } = await api.getBoard(boardId);
    setBoard(board);
  }

  async function handleDeleteCard(cardId: string) {
    removeCard(cardId);
    await api.deleteCard(cardId).catch(() => resyncFromServer());
  }

  async function handleDeleteList(listId: string) {
    removeList(listId);
    await api.deleteList(listId).catch(() => resyncFromServer());
  }

  if (loading) return <div className="p-8 text-slate-500">Loading board…</div>;
  if (error || !board) return <div className="p-8 text-red-600">{error ?? "Board not found"}</div>;

  const activeCard = activeId ? cardsById.get(activeId) : null;

  return (
    <div className="flex h-screen flex-col bg-slate-50">
      <header className="flex items-center gap-4 border-b border-slate-200 bg-white px-4 py-3">
        <button onClick={() => navigate("/")} className="text-sm text-slate-500 hover:text-slate-700">
          ← Boards
        </button>
        <h1 className="text-lg font-semibold text-slate-800">{board.title}</h1>
      </header>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
      >
        <div className="flex flex-1 gap-3 overflow-x-auto p-4">
          {board.lists.map((list) => (
            <List
              key={list.id}
              list={list}
              cards={(columns[list.id] ?? []).map((id) => cardsById.get(id)).filter((c): c is Card => Boolean(c))}
              onAddCard={(title) => handleAddCard(list.id, title)}
              onDeleteCard={handleDeleteCard}
              onDeleteList={() => handleDeleteList(list.id)}
            />
          ))}

          <div className="w-72 shrink-0">
            {addingList ? (
              <form onSubmit={handleAddList} className="rounded-lg bg-slate-100 p-2">
                <input
                  autoFocus
                  value={newListTitle}
                  onChange={(e) => setNewListTitle(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setAddingList(false)}
                  className="w-full rounded-md border border-slate-300 p-2 text-sm"
                  placeholder="List title"
                />
                <div className="mt-1 flex gap-2">
                  <button type="submit" className="rounded-md bg-blue-600 px-2 py-1 text-xs font-medium text-white">
                    Add list
                  </button>
                  <button type="button" onClick={() => setAddingList(false)} className="px-2 py-1 text-xs text-slate-500">
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAddingList(true)}
                className="w-full rounded-lg bg-slate-200/60 px-3 py-2 text-left text-sm text-slate-600 hover:bg-slate-200"
              >
                + Add a list
              </button>
            )}
          </div>
        </div>

        <DragOverlay>{activeCard ? <CardItem card={activeCard} dragging /> : null}</DragOverlay>
      </DndContext>
    </div>
  );
}
