/**
 * Regression: previously `reorder()` used `Array.indexOf` to find the
 * new position of the grabbed item, which is unsafe when the list
 * contains duplicate object references. The fixed implementation uses
 * `reorderArrayWithIndex` which returns the new index directly.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { reorderArrayWithIndex } from "../dist/esm/components/reorder.js";

test("reorderArrayWithIndex: returns new position after forward move", () => {
  const r = reorderArrayWithIndex(["a", "b", "c", "d"], 0, 2);
  assert.deepEqual(r.result, ["b", "c", "a", "d"]);
  assert.equal(r.newIndex, 2);
});

test("reorderArrayWithIndex: returns new position after backward move", () => {
  const r = reorderArrayWithIndex(["a", "b", "c", "d"], 3, 1);
  assert.deepEqual(r.result, ["a", "d", "b", "c"]);
  assert.equal(r.newIndex, 1);
});

test("reorderArrayWithIndex: clamped by lock returns clamped index", () => {
  const arr = [
    { id: "a", locked: false },
    { id: "b", locked: false },
    { id: "c", locked: true }, // barrier
    { id: "d", locked: false },
  ];
  const r = reorderArrayWithIndex(arr, 0, 3, (it) => it.locked);
  assert.equal(r.result[1].id, "a", "a clamped just before barrier");
  assert.equal(r.newIndex, 1);
});

test("reorderArrayWithIndex: duplicates do NOT confuse index tracking", () => {
  // The whole point of this fix: with duplicate values, indexOf would
  // return the FIRST match, not where we actually moved the item.
  const arr = ["x", "y", "x", "y", "x"];
  // Move index 0 ("x") to position 3.
  const r = reorderArrayWithIndex(arr, 0, 3);
  assert.deepEqual(r.result, ["y", "x", "y", "x", "x"]);
  // The moved "x" is now at index 3 — even though indexOf("x") would
  // return 1.
  assert.equal(r.newIndex, 3);
});

test("reorderArrayWithIndex: same position is no-op", () => {
  const r = reorderArrayWithIndex(["a", "b", "c"], 1, 1);
  assert.equal(r.newIndex, 1);
  assert.deepEqual(r.result, ["a", "b", "c"]);
});

test("reorderArrayWithIndex: out of bounds returns original", () => {
  const r = reorderArrayWithIndex(["a", "b"], -1, 1);
  assert.equal(r.newIndex, -1);
  assert.deepEqual(r.result, ["a", "b"]);
});

test("reorderArrayWithIndex: trying to move a locked item is a no-op", () => {
  const arr = [{ id: "a", locked: true }, { id: "b", locked: false }];
  const r = reorderArrayWithIndex(arr, 0, 1, (it) => it.locked);
  assert.equal(r.newIndex, 0);
  assert.equal(r.result[0].id, "a");
});
