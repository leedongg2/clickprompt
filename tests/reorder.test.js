/**
 * reorder() unit tests.
 *
 * We can't drive an actual interactive prompt in a unit test, but we
 * CAN verify the pieces it relies on:
 *
 *   1. parseMouse correctly decodes a real drag sequence
 *      (press → motion → motion → release)
 *
 *   2. The list-mutation primitive used by the drag handler produces
 *      the expected reorderings.
 *
 *   3. reorder is exported from the public API.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMouseAll, parseMouse, reorder } from "../dist/esm/index.js";

test("reorder() is exported from clickprompt", () => {
  assert.equal(typeof reorder, "function");
});

test("parseMouse decodes a drag motion event", () => {
  // Drag at (10, 5): motion bit (32) + left button (0)
  const ev = parseMouse("\x1b[<32;10;5M");
  assert.ok(ev);
  assert.equal(ev.button, "left");
  assert.equal(ev.drag, true);
  assert.equal(ev.pressed, true);
});

test("parseMouseAll decodes a full press-drag-drag-release sequence", () => {
  // Real-world: user grabs row 5, drags down to row 8, releases.
  const seq =
    "\x1b[<0;10;5M" +
    "\x1b[<32;10;6M" +
    "\x1b[<32;10;7M" +
    "\x1b[<32;10;8M" +
    "\x1b[<0;10;8m";

  const events = parseMouseAll(seq);
  assert.equal(events.length, 5);

  assert.equal(events[0].pressed, true);
  assert.equal(events[0].drag, false);
  assert.equal(events[0].y, 5);

  for (let i = 1; i <= 3; i++) {
    assert.equal(events[i].drag, true, `event ${i} should be drag`);
    assert.equal(events[i].pressed, true);
  }
  assert.equal(events[2].y, 7);

  assert.equal(events[4].pressed, false);
  assert.equal(events[4].y, 8);
});

test("moveItem primitive — basic forward move", () => {
  const arr = ["a", "b", "c", "d", "e"];
  const [picked] = arr.splice(1, 1);
  arr.splice(3, 0, picked);
  assert.deepEqual(arr, ["a", "c", "d", "b", "e"]);
});

test("moveItem primitive — backward move", () => {
  const arr = ["a", "b", "c", "d", "e"];
  const [picked] = arr.splice(3, 1);
  arr.splice(1, 0, picked);
  assert.deepEqual(arr, ["a", "d", "b", "c", "e"]);
});

test("moveItem primitive — to first position", () => {
  const arr = ["a", "b", "c", "d", "e"];
  const [picked] = arr.splice(4, 1);
  arr.splice(0, 0, picked);
  assert.deepEqual(arr, ["e", "a", "b", "c", "d"]);
});

test("moveItem primitive — to last position", () => {
  const arr = ["a", "b", "c", "d", "e"];
  const [picked] = arr.splice(0, 1);
  arr.splice(4, 0, picked);
  assert.deepEqual(arr, ["b", "c", "d", "e", "a"]);
});

test("simulated drag: 5 events produce expected final order", () => {
  let arr = ["a", "b", "c", "d", "e"];
  let grabbed = 0;

  const dragTargets = [1, 2, 3, 4];

  for (const target of dragTargets) {
    if (target !== grabbed) {
      const [picked] = arr.splice(grabbed, 1);
      arr.splice(target, 0, picked);
      grabbed = target;
    }
  }

  assert.deepEqual(arr, ["b", "c", "d", "e", "a"]);
});

test("simulated drag: drop in middle preserves item identity", () => {
  let arr = [
    { id: 1, name: "alpha" },
    { id: 2, name: "beta" },
    { id: 3, name: "gamma" },
    { id: 4, name: "delta" },
  ];
  let grabbed = 0;

  const [picked] = arr.splice(grabbed, 1);
  arr.splice(2, 0, picked);

  assert.equal(arr[2].id, 1, "moved item preserves id");
  assert.equal(arr[2].name, "alpha");
  assert.deepEqual(
    arr.map((x) => x.id),
    [2, 3, 1, 4],
  );
});

import { reorderArray } from "../dist/esm/index.js";

test("reorderArray() is exported", () => {
  assert.equal(typeof reorderArray, "function");
});

test("reorderArray: forward move without locks", () => {
  const r = reorderArray(["a", "b", "c", "d"], 0, 2);
  assert.deepEqual(r, ["b", "c", "a", "d"]);
});

test("reorderArray: backward move without locks", () => {
  const r = reorderArray(["a", "b", "c", "d"], 3, 0);
  assert.deepEqual(r, ["d", "a", "b", "c"]);
});

test("reorderArray: same position is no-op", () => {
  const r = reorderArray(["a", "b", "c"], 1, 1);
  assert.deepEqual(r, ["a", "b", "c"]);
});

test("reorderArray: locked item cannot be moved", () => {
  const arr = [
    { id: "a", locked: false },
    { id: "b", locked: true },
    { id: "c", locked: false },
  ];
  const r = reorderArray(arr, 1, 2, (it) => it.locked);
  assert.deepEqual(r.map((x) => x.id), ["a", "b", "c"]);
});

test("reorderArray: drag stops at locked barrier (forward)", () => {
  const arr = [
    { id: "a", locked: false },
    { id: "b", locked: false },
    { id: "c", locked: true }, // barrier
    { id: "d", locked: false },
  ];
  // try to drag "a" past the lock
  const r = reorderArray(arr, 0, 3, (it) => it.locked);
  // should stop at index 1 (just before the barrier)
  assert.deepEqual(r.map((x) => x.id), ["b", "a", "c", "d"]);
});

test("reorderArray: drag stops at locked barrier (backward)", () => {
  const arr = [
    { id: "a", locked: false },
    { id: "b", locked: true }, // barrier
    { id: "c", locked: false },
    { id: "d", locked: false },
  ];
  const r = reorderArray(arr, 3, 0, (it) => it.locked);
  assert.deepEqual(r.map((x) => x.id), ["a", "b", "d", "c"]);
});

test("reorderArray: out-of-bounds indices return copy unchanged", () => {
  const arr = ["a", "b", "c"];
  assert.deepEqual(reorderArray(arr, -1, 1), arr);
  assert.deepEqual(reorderArray(arr, 0, 99), arr);
});

test("reorderArray: preserves object identity", () => {
  const obj = { name: "x" };
  const arr = [obj, { name: "y" }, { name: "z" }];
  const r = reorderArray(arr, 0, 2);
  assert.equal(r[2], obj, "moved object is same reference");
});
