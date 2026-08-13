/**
 * Pure drag-and-drop reducer logic, factored out of BoardView so it can be
 * unit-tested directly against plain data -- no DOM, no @dnd-kit sensors,
 * no simulated pointer gestures required. BoardView's onDragOver/onDragEnd
 * handlers are thin wrappers around these two functions.
 */

export type Columns = Record<string, string[]>;

export function findContainer(columns: Columns, id: string): string | undefined {
  if (columns[id]) return id;
  return Object.keys(columns).find((listId) => columns[listId].includes(id));
}

/** Moves `activeId` into `overContainer` at `over`'s position, across containers. */
export function moveAcrossContainers(columns: Columns, activeId: string, overId: string): Columns {
  const activeContainer = findContainer(columns, activeId);
  const overContainer = findContainer(columns, overId);
  if (!activeContainer || !overContainer || activeContainer === overContainer) return columns;

  const activeItems = columns[activeContainer];
  const overItems = columns[overContainer];
  const overIndex = overItems.indexOf(overId);
  const newIndex = overIndex >= 0 ? overIndex : overItems.length;

  return {
    ...columns,
    [activeContainer]: activeItems.filter((id) => id !== activeId),
    [overContainer]: [...overItems.slice(0, newIndex), activeId, ...overItems.slice(newIndex)],
  };
}

export function reorderWithinContainer(items: string[], activeId: string, overId: string): string[] {
  const activeIndex = items.indexOf(activeId);
  const overIndex = items.indexOf(overId);
  if (activeIndex === -1 || overIndex === -1 || activeIndex === overIndex) return items;
  const next = items.filter((id) => id !== activeId);
  next.splice(overIndex, 0, activeId);
  return next;
}

export interface MovePatch {
  beforeId: string | null;
  afterId: string | null;
  listId?: string;
}

/**
 * Given the final columns state after a drop, and which list the card
 * originally belonged to, computes the API patch: the fractional-index
 * neighbors to land between, plus a `listId` if the card crossed lists.
 */
export function computeMovePatch(finalColumns: Columns, activeId: string, originalListId: string): MovePatch | null {
  const container = findContainer(finalColumns, activeId);
  if (!container) return null;
  const items = finalColumns[container];
  const index = items.indexOf(activeId);
  if (index === -1) return null;

  const beforeId = index > 0 ? items[index - 1] : null;
  const afterId = index < items.length - 1 ? items[index + 1] : null;
  const patch: MovePatch = { beforeId, afterId };
  if (container !== originalListId) patch.listId = container;
  return patch;
}
