/**
 * Regression tests for text-editing improvements (BUG #14 + #15).
 *
 * These verify the parseKey extensions and surrogate-pair safety
 * statically (the prompts themselves need a TTY to actually run, so
 * the dynamic behavior is tested in CI manually).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseKey } from "../dist/esm/keys.js";

// ---- BUG #14: parseKey new keys ----

test("BUG #14: parseKey recognizes ctrl-a (\\x01)", () => {
  const k = parseKey("\x01");
  assert.deepEqual(k, { key: "ctrl-a", char: "\x01" });
});

test("BUG #14: parseKey recognizes ctrl-e (\\x05)", () => {
  const k = parseKey("\x05");
  assert.equal(k.key, "ctrl-e");
});

test("BUG #14: parseKey recognizes ctrl-u (\\x15)", () => {
  const k = parseKey("\x15");
  assert.equal(k.key, "ctrl-u");
});

test("BUG #14: parseKey recognizes ctrl-w (\\x17)", () => {
  const k = parseKey("\x17");
  assert.equal(k.key, "ctrl-w");
});

test("BUG #14: parseKey recognizes ctrl-k (\\x0b)", () => {
  const k = parseKey("\x0b");
  assert.equal(k.key, "ctrl-k");
});

test("BUG #14: parseKey recognizes Delete (CSI 3~)", () => {
  const k = parseKey("\x1b[3~");
  assert.equal(k.key, "delete");
});

test("BUG #14: parseKey recognizes application-mode arrows", () => {
  assert.equal(parseKey("\x1bOA").key, "up");
  assert.equal(parseKey("\x1bOB").key, "down");
  assert.equal(parseKey("\x1bOC").key, "right");
  assert.equal(parseKey("\x1bOD").key, "left");
  assert.equal(parseKey("\x1bOH").key, "home");
  assert.equal(parseKey("\x1bOF").key, "end");
});

test("BUG #14: parseKey recognizes alternate home/end (CSI 7~/8~)", () => {
  assert.equal(parseKey("\x1b[7~").key, "home");
  assert.equal(parseKey("\x1b[8~").key, "end");
});

test("BUG #14: parseKey still works for old keys", () => {
  assert.equal(parseKey("\x1b[A").key, "up");
  assert.equal(parseKey("\r").key, "enter");
  assert.equal(parseKey("\x03").key, "ctrl-c");
  assert.equal(parseKey(" ").key, "space");
  assert.equal(parseKey("a").key, "a");
});

// ---- BUG #15: text.ts has surrogate-pair-safe helpers ----

test("BUG #15: text.ts contains stepBack/stepForward helpers", () => {
  const src = readFileSync(
    new URL("../src/components/text.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("stepBack"), "text.ts must have stepBack helper");
  assert.ok(src.includes("stepForward"), "text.ts must have stepForward helper");
  assert.ok(src.includes("0xdc00"), "must check low-surrogate range");
  assert.ok(src.includes("0xd800"), "must check high-surrogate range");
});

test("BUG #15: paste uses code-unit length, not codepoint count", () => {
  const src = readFileSync(
    new URL("../src/components/text.ts", import.meta.url),
    "utf8",
  );
  // After insertion, cursor should advance by inserted.length (code units)
  // so the next slice() doesn't land in the middle of a surrogate pair.
  assert.ok(
    src.includes("cursor += inserted.length"),
    "paste must use code-unit length",
  );
  assert.ok(
    !src.includes("cursor += [...inserted].length"),
    "must NOT use codepoint count",
  );
});

test("BUG #15: text.ts char-case uses k.char.length (handles potential paste-in-char)", () => {
  const src = readFileSync(
    new URL("../src/components/text.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("cursor += k.char.length"));
});

// ---- BUG #13: prompts adapter onCancel/onSubmit corrected ----

test("BUG #13: prompts adapter uses terkelg-compatible semantics", () => {
  const src = readFileSync(
    new URL("../src/adapters/prompts.ts", import.meta.url),
    "utf8",
  );
  // "=== false" check must be gone (was the inverted logic)
  assert.ok(
    !src.includes("onSubmit?.(q, answer, answers) === false"),
    "old inverted onSubmit check must be removed",
  );
  // truthy check must exist
  assert.ok(
    src.includes("options.onSubmit?.(q, answer, answers)"),
    "onSubmit truthy-return-aborts pattern must be present",
  );
});

// ---- Comprehensive end-to-end smoke ----

test("integration: all exports still resolvable post-fix", async () => {
  const mod = await import("../dist/esm/index.js");
  const required = [
    "text", "password", "number", "confirm", "toggle",
    "select", "multiselect", "autocomplete", "reorder", "spinner",
    "intro", "outro", "note", "log", "logSuccess", "logWarning", "logError",
    "parseMouse", "MouseBuffer", "parseKey",
    "visualWidth", "styledWidth", "stripAnsi",
    "CancelledError", "detectTerminal",
  ];
  for (const name of required) {
    assert.ok(name in mod, `Missing export: ${name}`);
  }
});
