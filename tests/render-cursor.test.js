/**
 * Regression: text() and autocomplete() reposition the cursor onto the
 * input/query line after rt.render() so the user can see where they're
 * typing. Before the fix, the runtime's render() walked up
 * `renderedLines` from wherever the cursor happened to be — which, after
 * the previous draw's `\x1b[1A`, was already one row above the bottom of
 * the rendered area. The clear loop therefore erased the wrong rows:
 *
 *   - the line above the prompt got blanked
 *   - the bottom line (error message) was never cleared
 *   - the new content drew on top of unrelated content
 *
 * The visible symptom: any text() with a validate() that fired an error
 * drifted up one row per keystroke after the error appeared, leaving an
 * orphan "  Too short" line behind.
 *
 * Fix: render() takes an optional `cursor: { up, col }` so it owns the
 * reposition, and tracks `cursorLineFromBottom` so the NEXT call steps
 * back down to the bottom before clearing.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Mirror the runtime's render() to exercise the sequence end-to-end.
function makeFakeRuntime() {
  const chunks = [];
  let renderedLines = 0;
  let cursorLineFromBottom = 0;

  const countLines = (s) => {
    if (s.length === 0) return 0;
    let n = 1;
    for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++;
    return n;
  };

  const render = (content, cursor) => {
    let out = "";
    if (cursorLineFromBottom > 0) {
      out += `\x1b[${cursorLineFromBottom}B`;
      cursorLineFromBottom = 0;
    }
    for (let i = 0; i < renderedLines; i++) {
      if (i > 0) out += "\x1b[1A";
      out += "\x1b[2K\r";
    }
    out += content;
    if (cursor) {
      if (cursor.up > 0) out += `\x1b[${cursor.up}A`;
      out += `\x1b[${cursor.col}G`;
      cursorLineFromBottom = cursor.up;
    }
    chunks.push(out);
    renderedLines = countLines(content);
  };

  return { render, chunks, state: () => ({ renderedLines, cursorLineFromBottom }) };
}

test("render() with cursor: tracks cursorLineFromBottom across draws", () => {
  const rt = makeFakeRuntime();

  // Draw 1: no error, 1 line, cursor stays on bottom (up = 0).
  rt.render("? msg > abc", { up: 0, col: 12 });
  assert.equal(rt.state().renderedLines, 1);
  assert.equal(rt.state().cursorLineFromBottom, 0);

  // Draw 2: error appears, 2 lines, cursor moves up 1 to input line.
  rt.render("? msg > abc\n  Too short", { up: 1, col: 12 });
  assert.equal(rt.state().renderedLines, 2);
  assert.equal(rt.state().cursorLineFromBottom, 1);

  // Draw 3 should step DOWN before walking up. The whole next chunk
  // must start with `\x1b[1B` (= move down 1).
  rt.render("? msg > abcd", { up: 0, col: 13 });
  const draw3 = rt.chunks[2];
  assert.ok(
    draw3.startsWith("\x1b[1B"),
    `Draw 3 must step down to the bottom of the previous render before clearing.\nGot: ${JSON.stringify(draw3)}`,
  );
  // After the step-down, the clear loop walks up `renderedLines` (was 2).
  // So we expect: 1B + 2K + 1A + 2K + content.
  assert.match(
    draw3,
    /^\x1b\[1B\x1b\[2K\r\x1b\[1A\x1b\[2K\r/,
    "expected step-down then two-line clear",
  );
  assert.equal(rt.state().cursorLineFromBottom, 0);
});

test("render() without cursor: behaves exactly like the old render", () => {
  const rt = makeFakeRuntime();

  rt.render("line1\nline2");
  assert.equal(rt.state().renderedLines, 2);
  assert.equal(rt.state().cursorLineFromBottom, 0);

  // Next call: cursor was left at end of "line2" (bottom). Should walk
  // up 1 line (renderedLines - 1) erasing as it goes — no leading 1B.
  rt.render("xxx");
  const second = rt.chunks[1];
  assert.ok(
    !second.startsWith("\x1b[1B"),
    "should not emit a 1B when cursor was on bottom",
  );
  assert.match(second, /^\x1b\[2K\r\x1b\[1A\x1b\[2K\r/);
});

test("render() emits everything in a single atomic write", () => {
  // The runtime's render() concatenates clear-sequence + content +
  // cursor-reposition into one output.write() call. Splitting them would
  // re-introduce flicker on fast redraws (mouse drag, spinner, paste).
  const rt = makeFakeRuntime();
  rt.render("first", { up: 0, col: 1 });
  rt.render("second\nline", { up: 1, col: 3 });
  assert.equal(rt.chunks.length, 2, "each render() must produce exactly one write");
});

// ---- Source-level guards: prevent regression by accidental refactor ----

test("text.ts uses rt.render(content, { up, col }) — no manual cursor writes", () => {
  const src = readFileSync(
    new URL("../src/components/text.ts", import.meta.url),
    "utf8",
  );
  // The draw() function should pass cursor through render(), not write
  // `\x1b[NA` / `\x1b[colG` separately afterwards.
  assert.match(
    src,
    /rt\.render\([\s\S]+?\{\s*\n?\s*up:\s*line2\s*\?\s*1\s*:\s*0,/,
    "text.ts draw() should pass `up` to rt.render",
  );
  // The old broken pattern is forbidden.
  assert.doesNotMatch(
    src,
    /rt\.output\.write\(["`]\\x1b\[1A["`]\)/,
    "text.ts must not emit `\\x1b[1A` on its own — use render's cursor option",
  );
});

test("autocomplete.ts uses rt.render(content, { up, col })", () => {
  const src = readFileSync(
    new URL("../src/components/autocomplete.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    src,
    /rt\.render\([\s\S]+?\{\s*\n?\s*up:\s*linesBelow,/,
    "autocomplete.ts draw() should pass `up` to rt.render",
  );
  assert.doesNotMatch(
    src,
    /rt\.output\.write\(`\\x1b\[\$\{linesBelow\}A`\)/,
    "autocomplete.ts must not emit `\\x1b[NA` on its own",
  );
});

test("runtime.ts cleanup steps cursor down before clearLines", () => {
  const src = readFileSync(
    new URL("../src/internal/runtime.ts", import.meta.url),
    "utf8",
  );
  // The cleanup must restore the cursor to the bottom of the rendered
  // area before calling clearLines — otherwise the same wrong-row erasure
  // happens on prompt completion.
  const idx = src.indexOf("cleanup: () => {");
  assert.ok(idx > 0, "cleanup not found");
  const slice = src.slice(idx, idx + 1200);
  assert.match(
    slice,
    /if \(cursorLineFromBottom > 0\)[\s\S]+?\\x1b\[\$\{cursorLineFromBottom\}B[\s\S]+?clearLines\(/,
    "cleanup must step down by cursorLineFromBottom before clearLines",
  );
});
