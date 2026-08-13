import { describe, expect, it } from "vitest";
import { computeMovePatch, findContainer, moveAcrossContainers, reorderWithinContainer, type Columns } from "../src/dndLogic";

describe("findContainer", () => {
  const columns: Columns = { listA: ["a1", "a2"], listB: ["b1"] };

  it("finds the list containing an item id", () => {
    expect(findContainer(columns, "a2")).toBe("listA");
    expect(findContainer(columns, "b1")).toBe("listB");
  });

  it("returns the id itself when it's a list id (empty-list drop target)", () => {
    expect(findContainer(columns, "listB")).toBe("listB");
  });

  it("returns undefined for an unknown id", () => {
    expect(findContainer(columns, "nope")).toBeUndefined();
  });
});

describe("moveAcrossContainers", () => {
  it("moves an item from one list to another at the hovered position", () => {
    const columns: Columns = { listA: ["a1", "a2"], listB: ["b1", "b2"] };
    const result = moveAcrossContainers(columns, "a1", "b2");
    expect(result.listA).toEqual(["a2"]);
    expect(result.listB).toEqual(["b1", "a1", "b2"]);
  });

  it("appends to the end when hovering the empty-list container itself", () => {
    const columns: Columns = { listA: ["a1"], listB: [] };
    const result = moveAcrossContainers(columns, "a1", "listB");
    expect(result.listA).toEqual([]);
    expect(result.listB).toEqual(["a1"]);
  });

  it("is a no-op when active and over are in the same container", () => {
    const columns: Columns = { listA: ["a1", "a2"] };
    const result = moveAcrossContainers(columns, "a1", "a2");
    expect(result).toBe(columns); // same reference: genuinely untouched
  });

  it("is a no-op for unknown ids", () => {
    const columns: Columns = { listA: ["a1"] };
    expect(moveAcrossContainers(columns, "ghost", "a1")).toBe(columns);
  });
});

describe("reorderWithinContainer", () => {
  it("moves an item earlier in the list", () => {
    expect(reorderWithinContainer(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
  });

  it("moves an item later in the list", () => {
    expect(reorderWithinContainer(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
  });

  it("is a no-op when active === over", () => {
    const items = ["a", "b", "c"];
    expect(reorderWithinContainer(items, "b", "b")).toBe(items);
  });

  it("is a no-op for an id not present", () => {
    const items = ["a", "b"];
    expect(reorderWithinContainer(items, "ghost", "a")).toBe(items);
  });
});

describe("computeMovePatch", () => {
  it("computes beforeId/afterId for a middle position", () => {
    const columns: Columns = { listA: ["a1", "moved", "a2"] };
    const patch = computeMovePatch(columns, "moved", "listA");
    expect(patch).toEqual({ beforeId: "a1", afterId: "a2" });
  });

  it("computes null beforeId at the start of a list", () => {
    const columns: Columns = { listA: ["moved", "a2"] };
    const patch = computeMovePatch(columns, "moved", "listA");
    expect(patch).toEqual({ beforeId: null, afterId: "a2" });
  });

  it("computes null afterId at the end of a list", () => {
    const columns: Columns = { listA: ["a1", "moved"] };
    const patch = computeMovePatch(columns, "moved", "listA");
    expect(patch).toEqual({ beforeId: "a1", afterId: null });
  });

  it("computes both null for a lone item", () => {
    const columns: Columns = { listA: ["moved"] };
    const patch = computeMovePatch(columns, "moved", "listA");
    expect(patch).toEqual({ beforeId: null, afterId: null });
  });

  it("includes listId when the card crossed into a different list", () => {
    const columns: Columns = { listA: [], listB: ["moved"] };
    const patch = computeMovePatch(columns, "moved", "listA");
    expect(patch).toEqual({ beforeId: null, afterId: null, listId: "listB" });
  });

  it("omits listId when the card stayed in its original list", () => {
    const columns: Columns = { listA: ["moved"] };
    const patch = computeMovePatch(columns, "moved", "listA");
    expect(patch).not.toHaveProperty("listId");
  });

  it("returns null when the card can't be found anywhere", () => {
    const columns: Columns = { listA: ["a1"] };
    expect(computeMovePatch(columns, "ghost", "listA")).toBeNull();
  });
});

describe("moveAcrossContainers + computeMovePatch integration", () => {
  it("matches @dnd-kit's own reference pattern: dragOver crosses containers, dragEnd fine-tunes position", () => {
    // This mirrors exactly how BoardView drives these two functions: onDragOver
    // calls moveAcrossContainers as the pointer crosses from one list into
    // another, and onDragEnd calls reorderWithinContainer once more against
    // wherever it's now hovering -- the same two-step recipe from @dnd-kit's
    // own multi-container sortable example.
    let columns: Columns = { todo: ["t1", "t2"], done: ["d1"] };

    // onDragOver: pointer crosses from `todo` into `done`, hovering over d1.
    columns = moveAcrossContainers(columns, "t1", "d1");
    expect(columns).toEqual({ todo: ["t2"], done: ["t1", "d1"] });

    // onDragEnd: still hovering over d1 -- reorderWithinContainer re-settles
    // t1 relative to d1 using the same before/after semantics arrayMove
    // would, landing it immediately after rather than before.
    columns = { ...columns, done: reorderWithinContainer(columns.done, "t1", "d1") };
    expect(columns.done).toEqual(["d1", "t1"]);

    const patch = computeMovePatch(columns, "t1", "todo");
    expect(patch).toEqual({ beforeId: "d1", afterId: null, listId: "done" });
  });
});
