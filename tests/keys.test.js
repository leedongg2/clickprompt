import { test } from "node:test";
import assert from "node:assert/strict";
import { parseKey } from "../dist/esm/keys.js";

test("parses arrow keys", () => {
  assert.equal(parseKey("\x1b[A")?.key, "up");
  assert.equal(parseKey("\x1b[B")?.key, "down");
  assert.equal(parseKey("\x1b[C")?.key, "right");
  assert.equal(parseKey("\x1b[D")?.key, "left");
});

test("parses control keys", () => {
  assert.equal(parseKey("\r")?.key, "enter");
  assert.equal(parseKey("\n")?.key, "enter");
  assert.equal(parseKey(" ")?.key, "space");
  assert.equal(parseKey("\t")?.key, "tab");
  assert.equal(parseKey("\x1b")?.key, "esc");
  assert.equal(parseKey("\x03")?.key, "ctrl-c");
  assert.equal(parseKey("\x7f")?.key, "backspace");
});

test("parses page nav", () => {
  assert.equal(parseKey("\x1b[5~")?.key, "pageup");
  assert.equal(parseKey("\x1b[6~")?.key, "pagedown");
  assert.equal(parseKey("\x1b[H")?.key, "home");
  assert.equal(parseKey("\x1b[F")?.key, "end");
});

test("parses single chars", () => {
  assert.equal(parseKey("z")?.key, "char");
  assert.equal(parseKey("z")?.char, "z");
});

test("returns null for empty", () => {
  assert.equal(parseKey(""), null);
});
