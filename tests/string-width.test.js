import { test } from "node:test";
import assert from "node:assert/strict";
import {
  visualWidth,
  stripAnsi,
  styledWidth,
} from "../dist/esm/internal/string-width.js";

test("visualWidth: ASCII", () => {
  assert.equal(visualWidth("hello"), 5);
  assert.equal(visualWidth(""), 0);
});

test("visualWidth: Korean (Hangul Syllables)", () => {
  assert.equal(visualWidth("안녕"), 4);
  assert.equal(visualWidth("동규"), 4);
});

test("visualWidth: Chinese / Japanese", () => {
  assert.equal(visualWidth("你好"), 4);
  assert.equal(visualWidth("こんにちは"), 10);
  assert.equal(visualWidth("カタカナ"), 8);
});

test("visualWidth: mixed ASCII + Korean", () => {
  assert.equal(visualWidth("a안b녕c"), 7); // 1+2+1+2+1
});

test("visualWidth: control chars are width 0", () => {
  assert.equal(visualWidth("a\x00b"), 2);
  assert.equal(visualWidth("a\x1bb"), 2);
  assert.equal(visualWidth("\x07hello\x7f"), 5); // bell + DEL
});

test("visualWidth: emoji (BMP and supplementary planes)", () => {
  assert.equal(visualWidth("🔥"), 2);
  assert.equal(visualWidth("🎯🚀"), 4);
});

test("stripAnsi: removes color codes", () => {
  assert.equal(stripAnsi("\x1b[31mhi\x1b[0m"), "hi");
  assert.equal(stripAnsi("\x1b[1;36mhello\x1b[22;39m world"), "hello world");
});

test("stripAnsi: preserves plain text", () => {
  assert.equal(stripAnsi("plain"), "plain");
  assert.equal(stripAnsi(""), "");
});

test("stripAnsi: removes cursor movement codes", () => {
  assert.equal(stripAnsi("\x1b[2K\rhi"), "\rhi"); // \r is not CSI
  assert.equal(stripAnsi("\x1b[1Ahi"), "hi");
});

test("styledWidth: combines strip + visual width", () => {
  assert.equal(styledWidth("\x1b[1m안녕\x1b[0m"), 4);
  assert.equal(styledWidth("\x1b[36m? \x1b[0m\x1b[1mHello\x1b[22m"), 7);
});

// ============== Composite emoji clusters ==============

test("visualWidth: ZWJ family cluster", () => {
  // 👨‍👩‍👧 = 👨 + ZWJ + 👩 + ZWJ + 👧
  assert.equal(visualWidth("👨‍👩‍👧"), 2);
});

test("visualWidth: ZWJ four-person family", () => {
  // 👨‍👩‍👧‍👦
  assert.equal(visualWidth("👨‍👩‍👧‍👦"), 2);
});

test("visualWidth: man technologist (ZWJ)", () => {
  // 👨‍💻 = 👨 + ZWJ + 💻
  assert.equal(visualWidth("👨‍💻"), 2);
});

test("visualWidth: regional indicator flag pair", () => {
  // 🇰🇷 = 🇰 + 🇷
  assert.equal(visualWidth("🇰🇷"), 2);
  assert.equal(visualWidth("🇺🇸"), 2);
  assert.equal(visualWidth("🇯🇵"), 2);
});

test("visualWidth: two flags side by side", () => {
  // 🇰🇷🇺🇸 = two flags
  assert.equal(visualWidth("🇰🇷🇺🇸"), 4);
});

test("visualWidth: emoji with skin tone modifier", () => {
  // 👋🏻 = 👋 + 🏻 (light skin)
  assert.equal(visualWidth("👋🏻"), 2);
  assert.equal(visualWidth("👋🏿"), 2);
});

test("visualWidth: VS16 promotes narrow to wide (emoji presentation)", () => {
  // ☎️ = ☎ (U+260E) + VS16
  assert.equal(visualWidth("☎️"), 2);
  // ❤️ = ❤ (U+2764) + VS16
  assert.equal(visualWidth("❤️"), 2);
  // ✈️
  assert.equal(visualWidth("✈️"), 2);
  // ⭐ is already wide (no VS16 needed)
  assert.equal(visualWidth("⭐"), 2);
});

test("visualWidth: narrow base without VS16 stays narrow", () => {
  assert.equal(visualWidth("☎"), 1);
  assert.equal(visualWidth("❤"), 1);
  assert.equal(visualWidth("✈"), 1);
});

test("visualWidth: VS15 keeps text presentation (no promotion)", () => {
  // ☎︎ = ☎ + VS15 (text style)
  assert.equal(visualWidth("☎\uFE0E"), 1);
});

test("visualWidth: complex mixed string", () => {
  // "안녕 👋🏻 from 🇰🇷!" 
  // 안녕(4) + space(1) + 👋🏻(2) + " from "(6) + 🇰🇷(2) + "!"(1) = 16
  assert.equal(visualWidth("안녕 👋🏻 from 🇰🇷!"), 16);
});

test("visualWidth: kissing couple ZWJ", () => {
  // 👩‍❤️‍💋‍👨 = 👩 + ZWJ + ❤ + VS16 + ZWJ + 💋 + ZWJ + 👨
  // (kiss: woman, man)
  assert.equal(visualWidth("👩‍❤️‍💋‍👨"), 2);
});

test("visualWidth: rainbow flag (ZWJ)", () => {
  // 🏳️‍🌈 = 🏳 + VS16 + ZWJ + 🌈
  assert.equal(visualWidth("🏳️‍🌈"), 2);
});

test("visualWidth: single regional indicator (no pair)", () => {
  // Lone RI character — most terminals render it as the letter inside a box.
  // Our heuristic counts it as 2 (it's part of a pair the user just didn't complete).
  assert.equal(visualWidth("🇰"), 2);
});

test("visualWidth: numbers and ASCII unaffected", () => {
  assert.equal(visualWidth("12345"), 5);
  assert.equal(visualWidth("hello world"), 11);
});
