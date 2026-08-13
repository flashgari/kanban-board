import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Card } from "../types";

export function CardItem({
  card,
  onDelete,
  dragging = false,
}: {
  card: Card;
  onDelete?: () => void;
  dragging?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: card.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={`group rounded-md border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm hover:shadow ${
        dragging ? "shadow-lg ring-2 ring-blue-400" : ""
      }`}
      data-testid="card"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="whitespace-pre-wrap break-words">{card.title}</span>
        {onDelete && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="invisible shrink-0 text-slate-400 hover:text-red-500 group-hover:visible"
            aria-label={`Delete ${card.title}`}
          >
            ×
          </button>
        )}
      </div>
      {card.description && <p className="mt-1 text-xs text-slate-500">{card.description}</p>}
    </div>
  );
}
