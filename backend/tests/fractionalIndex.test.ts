import { describe, expect, it } from "vitest";
import { generateKeyBetween, generateNKeysBetween } from "../src/fractionalIndex.js";

describe("generateKeyBetween", () => {
  it("returns a starting key when both bounds are unbounded", () => {
    const key = generateKeyBetween(null, null);
    expect(key.length).toBeGreaterThan(0);
  });

  it("generates a key before an existing one", () => {
    const first = generateKeyBetween(null, null);
    const before = generateKeyBetween(null, first);
    expect(before < first).toBe(true);
  });

  it("generates a key after an existing one", () => {
    const first = generateKeyBetween(null, null);
    const after = generateKeyBetween(first, null);
    expect(after > first).toBe(true);
  });

  it("generates a key strictly between two adjacent-looking keys", () => {
    const a = "a";
    const b = "b";
    const mid = generateKeyBetween(a, b);
    expect(mid > a).toBe(true);
    expect(mid < b).toBe(true);
  });

  it("rejects lower >= upper", () => {
    expect(() => generateKeyBetween("b", "a")).toThrow();
    expect(() => generateKeyBetween("a", "a")).toThrow();
  });

  it("supports 200 repeated insertions between the same pair, always ordered", () => {
    // Worst case for fractional indexing: always inserting into the
    // narrowest possible gap, forcing key length to grow every time.
    let lower: string | null = "a";
    let upper: string | null = "b";
    const generated: string[] = [];
    for (let i = 0; i < 200; i++) {
      const key = generateKeyBetween(lower, upper);
      expect(key > (lower ?? "")).toBe(true);
      expect(upper === null || key < upper).toBe(true);
      generated.push(key);
      upper = key; // keep narrowing the gap from above
    }
    const sorted = [...generated].sort();
    expect(generated.slice().reverse()).toEqual(sorted); // inserted in descending order
    expect(new Set(generated).size).toBe(generated.length); // all distinct
  });

  it("supports building an ordered list purely by repeated append-at-end", () => {
    let key: string | null = null;
    const keys: string[] = [];
    for (let i = 0; i < 500; i++) {
      key = generateKeyBetween(key, null);
      keys.push(key);
    }
    const sorted = [...keys].sort();
    expect(keys).toEqual(sorted);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("matches random insert-at-random-position order against an array reference model", () => {
    // Reference model: a plain array where we insert values at a chosen
    // index directly. The fractional-index keys, once sorted, must
    // reproduce the same relative order the reference array ended up in.
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };

    const reference: number[] = [];
    const keyed: { value: number; key: string }[] = [];

    for (let i = 0; i < 300; i++) {
      const pos = Math.floor(rand() * (reference.length + 1));
      reference.splice(pos, 0, i);

      const lowerKey = pos === 0 ? null : keyed[pos - 1].key;
      const upperKey = pos === keyed.length ? null : keyed[pos].key;
      const key = generateKeyBetween(lowerKey, upperKey);
      keyed.splice(pos, 0, { value: i, key });
    }

    const sortedByKey = [...keyed].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    expect(sortedByKey.map((k) => k.value)).toEqual(reference);
  });
});

describe("generateNKeysBetween", () => {
  it("returns n distinct, correctly ordered keys", () => {
    const keys = generateNKeysBetween(null, null, 20);
    expect(keys.length).toBe(20);
    const sorted = [...keys].sort();
    expect(keys).toEqual(sorted);
    expect(new Set(keys).size).toBe(20);
  });

  it("returns an empty array for n = 0", () => {
    expect(generateNKeysBetween(null, null, 0)).toEqual([]);
  });

  it("fits entirely within given bounds", () => {
    const lower = "a";
    const upper = "b";
    const keys = generateNKeysBetween(lower, upper, 15);
    for (const key of keys) {
      expect(key > lower).toBe(true);
      expect(key < upper).toBe(true);
    }
  });
});
