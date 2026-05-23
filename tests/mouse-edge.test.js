import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMouse, parseMouseAll } from "../dist/esm/mouse.js";

test("alt + click", () => {
  const ev = parseMouse("\x1b[<8;5;5M"); // 0 | 8
  assert.equal(ev?.button, "left");
  assert.equal(ev?.alt, true);
  assert.equal(ev?.ctrl, false);
  assert.equal(ev?.shift, false);
});

test("shift + ctrl + middle click", () => {
  const ev = parseMouse("\x1b[<21;5;5M"); // 1 | 4 | 16
  assert.equal(ev?.button, "middle");
  assert.equal(ev?.shift, true);
  assert.equal(ev?.ctrl, true);
});

test("drag with left button", () => {
  const ev = parseMouse("\x1b[<32;10;10M"); // 0 | 32
  assert.equal(ev?.button, "left");
  assert.equal(ev?.drag, true);
});

test("wheel horizontal", () => {
  const left = parseMouse("\x1b[<66;1;1M");
  const right = parseMouse("\x1b[<67;1;1M");
  assert.equal(left?.button, "wheel-left");
  assert.equal(right?.button, "wheel-right");
});

test("malformed sequences return null", () => {
  assert.equal(parseMouse("\x1b[<M"), null);
  assert.equal(parseMouse("\x1b[<abc;1;1M"), null);
  assert.equal(parseMouse("[<0;1;1M"), null); // missing ESC
});

test("parseMouseAll on empty string", () => {
  assert.deepEqual(parseMouseAll(""), []);
});

test("parseMouseAll preserves order", () => {
  const evs = parseMouseAll("\x1b[<0;1;1M\x1b[<65;2;2M\x1b[<64;3;3M");
  assert.equal(evs.length, 3);
  assert.equal(evs[0].button, "left");
  assert.equal(evs[1].button, "wheel-down");
  assert.equal(evs[2].button, "wheel-up");
});

test("regex state does not leak between calls", () => {
  // global regex lastIndex bug would break this
  for (let i = 0; i < 10; i++) {
    const ev = parseMouse("\x1b[<0;5;5M");
    assert.ok(ev, `iteration ${i}`);
  }
});

test("handles event mixed with surrounding text", () => {
  const ev = parseMouse("garbage\x1b[<0;1;1Mmoregarbage");
  assert.equal(ev?.button, "left");
});
