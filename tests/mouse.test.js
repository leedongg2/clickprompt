import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseMouse,
  parseMouseAll,
  stripMouse,
} from "../dist/esm/mouse.js";

test("parses left button press", () => {
  const ev = parseMouse("\x1b[<0;10;5M");
  assert.ok(ev);
  assert.equal(ev.button, "left");
  assert.equal(ev.x, 10);
  assert.equal(ev.y, 5);
  assert.equal(ev.pressed, true);
});

test("parses left button release", () => {
  const ev = parseMouse("\x1b[<0;10;5m");
  assert.ok(ev);
  assert.equal(ev.button, "left");
  assert.equal(ev.pressed, false);
});

test("parses right button", () => {
  const ev = parseMouse("\x1b[<2;1;1M");
  assert.equal(ev?.button, "right");
});

test("parses wheel up", () => {
  const ev = parseMouse("\x1b[<64;30;15M");
  assert.equal(ev?.button, "wheel-up");
});

test("parses wheel down", () => {
  const ev = parseMouse("\x1b[<65;30;15M");
  assert.equal(ev?.button, "wheel-down");
});

test("decodes shift+left", () => {
  const ev = parseMouse("\x1b[<4;5;5M");
  assert.equal(ev?.button, "left");
  assert.equal(ev?.shift, true);
  assert.equal(ev?.ctrl, false);
});

test("decodes ctrl+wheel-down", () => {
  const ev = parseMouse("\x1b[<81;5;5M"); // 65 | 16
  assert.equal(ev?.button, "wheel-down");
  assert.equal(ev?.ctrl, true);
});

test("decodes drag (motion bit)", () => {
  const ev = parseMouse("\x1b[<32;5;5M"); // left + motion
  assert.equal(ev?.button, "left");
  assert.equal(ev?.drag, true);
});

test("returns null for non-mouse input", () => {
  assert.equal(parseMouse("hello"), null);
  assert.equal(parseMouse("\x1b[A"), null);
  assert.equal(parseMouse(""), null);
});

test("handles large coordinates (>223) — SGR's whole point", () => {
  const ev = parseMouse("\x1b[<0;500;1000M");
  assert.equal(ev?.x, 500);
  assert.equal(ev?.y, 1000);
});

test("parseMouseAll captures batched events", () => {
  const evs = parseMouseAll("\x1b[<64;1;1M\x1b[<64;1;1M\x1b[<64;1;1M");
  assert.equal(evs.length, 3);
  assert.ok(evs.every((e) => e.button === "wheel-up"));
});

test("parseMouseAll handles mixed press + release", () => {
  const evs = parseMouseAll("\x1b[<0;5;5M\x1b[<0;5;5m");
  assert.equal(evs.length, 2);
  assert.equal(evs[0].pressed, true);
  assert.equal(evs[1].pressed, false);
});

test("stripMouse removes only mouse sequences", () => {
  const out = stripMouse("\x1b[<0;1;1Mhello\x1b[<64;2;2M world");
  assert.equal(out, "hello world");
});

test("stripMouse leaves keyboard escapes intact", () => {
  const out = stripMouse("\x1b[A\x1b[<0;1;1M\x1b[B");
  assert.equal(out, "\x1b[A\x1b[B");
});

test("accepts Buffer input", () => {
  const buf = Buffer.from("\x1b[<0;7;3M", "utf8");
  const ev = parseMouse(buf);
  assert.equal(ev?.x, 7);
  assert.equal(ev?.y, 3);
});
