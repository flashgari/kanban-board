import { useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { Card, List as ListType } from "../types";
import { CardItem } from "./CardItem";

export function List({
  list,
  cards,
  onAddCard,
  onDeleteCard,
  onDeleteList,
}: {
  list: ListType;
  cards: Card[];
  onAddCard: (title: string) => void;
  onDeleteCard: (cardId: string) => void;
  onDeleteList: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const { setNodeRef } = useDroppable({ id: list.id });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    onAddCard(trimmed);
    setTitle("");
    setAdding(false);
  }

  return (
    <div className="flex w-72 shrink-0 flex-col rounded-lg bg-slate-100 p-2">
      <div className="mb-2 flex items-center justify-between px-1">
        <h3 className="text-sm font-semibold text-slate-700">{list.title}</h3>
        <button
          type="button"
          onClick={onDeleteList}
          className="text-slate-400 hover:text-red-500"
          aria-label={`Delete list ${list.title}`}
        >
          ×
        </button>
      </div>

      <div ref={setNodeRef} className="flex min-h-[60px] flex-1 flex-col gap-2">
        <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          {cards.map((card) => (
            <CardItem key={card.id} card={card} onDelete={() => onDeleteCard(card.id)} />
          ))}
        </SortableContext>
      </div>

      {adding ? (
        <form onSubmit={submit} className="mt-2">
          <textarea
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(e);
              }
              if (e.key === "Escape") setAdding(false);
            }}
            className="w-full resize-none rounded-md border border-slate-300 p-2 text-sm"
            rows={2}
            placeholder="Card title"
          />
          <div className="mt-1 flex gap-2">
            <button type="submit" className="rounded-md bg-blue-600 px-2 py-1 text-xs font-medium text-white">
              Add card
            </button>
            <button type="button" onClick={() => setAdding(false)} className="px-2 py-1 text-xs text-slate-500">
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-2 rounded-md px-2 py-1 text-left text-xs text-slate-500 hover:bg-slate-200"
        >
          + Add a card
        </button>
      )}
    </div>
  );
}
