/**
 * Regression: paste handling used to use codepoint count for cursor
 * advancement while value.slice() uses UTF-16 code units. After pasting
 * an emoji the cursor landed inside a surrogate pair, breaking the
 * next render.
 *
 * We can't drive the interactive prompt in unit tests, but we can
 * verify the math directly: simulate the paste branch and confirm the
 * cursor index is a valid UTF-16 offset in the resulting string.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

/** Replicates the paste branch from text.ts / autocomplete.ts. */
function applyPaste(value, cursor, data) {
  let inserted = "";
  for (const ch of data) {
    const code = ch.codePointAt(0);
    if (code >= 0x20 && code !== 0x7f) inserted += ch;
  }
  const newValue = value.slice(0, cursor) + inserted + value.slice(cursor);
  const newCursor = cursor + inserted.length; // UTF-16 units, NOT codepoints
  return { value: newValue, cursor: newCursor, inserted };
}

test("paste: ASCII at end", () => {
  const r = applyPaste("abc", 3, "def");
  assert.equal(r.value, "abcdef");
  assert.equal(r.cursor, 6);
});

test("paste: ASCII in middle", () => {
  const r = applyPaste("abc", 1, "XYZ");
  assert.equal(r.value, "aXYZbc");
  assert.equal(r.cursor, 4);
});

test("paste: Korean is multi-codepoint string-safe", () => {
  const r = applyPaste("", 0, "안녕");
  assert.equal(r.value, "안녕");
  // Hangul is BMP so each char is 1 UTF-16 unit.
  assert.equal(r.cursor, 2);
  // Cursor lands at a valid string boundary.
  assert.equal(r.value.slice(0, r.cursor), "안녕");
});

test("paste: emoji surrogate pair - cursor lands at boundary", () => {
  const r = applyPaste("hi ", 3, "🎯");
  assert.equal(r.value, "hi 🎯");
  // 🎯 = surrogate pair = 2 UTF-16 units. Cursor must be 3+2=5.
  assert.equal(r.cursor, 5);
  // No high-surrogate hanging off the end.
  const last = r.value.charCodeAt(r.cursor - 1);
  assert.ok(last >= 0xdc00 && last <= 0xdfff, "ends on low surrogate");
});

test("paste: multiple emojis preserve string boundaries", () => {
  const r = applyPaste("", 0, "🔥🎯🚀");
  // Each emoji = 2 UTF-16 units. Total = 6.
  assert.equal(r.value, "🔥🎯🚀");
  assert.equal(r.cursor, 6);
  assert.equal(r.value.length, 6);
});

test("paste: filters control chars but keeps printable", () => {
  const r = applyPaste("", 0, "hello\x07\x00world");
  assert.equal(r.value, "helloworld");
  assert.equal(r.cursor, 10);
});

test("paste: preserves DEL is filtered (0x7f)", () => {
  const r = applyPaste("", 0, "ab\x7fcd");
  assert.equal(r.value, "abcd");
  assert.equal(r.cursor, 4);
});

test("paste: mixed ASCII + Korean + emoji", () => {
  const r = applyPaste("", 0, "hi 안녕 🎯");
  assert.equal(r.value, "hi 안녕 🎯");
  // h(1)i(1) (1)안(1)녕(1) (1)🎯(2) = 8 UTF-16 units
  assert.equal(r.cursor, 8);
});

test("paste: empty/whitespace-only is filtered to nothing useful", () => {
  // Tab and newline are < 0x20 so they get filtered.
  const r = applyPaste("x", 1, "\t\n");
  assert.equal(r.value, "x");
  assert.equal(r.cursor, 1);
});

test("paste: cursor is a valid string-slice boundary after every case", () => {
  const cases = [
    { value: "", cursor: 0, data: "🎯" },
    { value: "hi", cursor: 2, data: "🎯🔥" },
    { value: "안녕", cursor: 2, data: "🎯" },
    { value: "🎯", cursor: 2, data: "안녕" },
  ];
  for (const c of cases) {
    const r = applyPaste(c.value, c.cursor, c.data);
    // Re-slice with the new cursor — must produce a well-formed string
    // (no orphan surrogate). The clearest check: slicing then re-joining
    // equals the full value.
    const before = r.value.slice(0, r.cursor);
    const after = r.value.slice(r.cursor);
    assert.equal(before + after, r.value);
    // No lone high surrogate at the boundary.
    if (before.length > 0) {
      const last = before.charCodeAt(before.length - 1);
      const isLoneHighSurrogate = last >= 0xd800 && last <= 0xdbff;
      assert.equal(isLoneHighSurrogate, false, `lone high surrogate at boundary for ${JSON.stringify(c)}`);
    }
  }
});
