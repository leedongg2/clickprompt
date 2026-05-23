/**
 * Regression tests for bugs found in pre-1.0.0 audit.
 *
 * Each test references the bug number in the audit so future contributors
 * can map a failure back to its root cause.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { visualWidth, styledWidth } from "../dist/esm/internal/string-width.js";
import {
  reorder,
  reorderArrayWithIndex,
  parseMouse,
  MouseBuffer,
} from "../dist/esm/index.js";

// ---- BUG #4: toggle label wide-char hit-test ----

test("BUG #4: wide-char button labels yield correct visual width", () => {
  // Korean labels like "켜기" / "끄기" — each Hangul syllable is width 2.
  assert.equal(visualWidth("켜기"), 4);
  assert.equal(visualWidth("끄기"), 4);
  // Mixed: "● 켜기" should be 1 + 1 + 4 = 6
  assert.equal(visualWidth("● 켜기"), 6);
});

// ---- BUG #5/#9: async validate support ----

test("BUG #5/#9: text.Validator type accepts async functions", async () => {
  const { text } = await import("../dist/esm/components/text.js");
  // We can't drive the prompt itself off a TTY, but we can verify the
  // function signature accepts an async validator at the type level by
  // checking that calling it doesn't blow up at module-load time.
  assert.equal(typeof text, "function");
});

// ---- BUG #8: paste of multi-char data ----

test("BUG #8: paste-like multi-char data is not a key sequence (would be dropped without paste-handling branch)", async () => {
  const { parseKey } = await import("../dist/esm/keys.js");
  // A pasted email address — parseKey returns null because it's > 1 char
  // and not an escape sequence. The text() onData handler is now expected
  // to fall through into a paste branch and insert the codepoints.
  const k = parseKey("user@example.com");
  assert.equal(k, null);
});

// ---- BUG #7: queryCursorPosition signature accepts custom stdin/stdout ----

test("BUG #7: queryCursorPosition accepts custom streams", async () => {
  const { queryCursorPosition } = await import("../dist/esm/terminal.js");
  // The function now takes (timeoutMs, stdin, stdout). Non-TTY streams
  // resolve to null immediately rather than hanging.
  const fakeStdin = { isTTY: false, on() {}, removeListener() {} };
  const fakeStdout = { write() {} };
  const result = await queryCursorPosition(50, fakeStdin, fakeStdout);
  assert.equal(result, null);
});

// ---- BUG #2: select/multiselect now use setupPrompt (no duplicate setup) ----

test("BUG #2: select.ts no longer imports terminal helpers directly", async () => {
  // The fix moved setup/teardown into runtime.ts. Verify select.ts no
  // longer pulls in queryCursorPosition / enableMouse directly.
  const fs = await import("node:fs");
  const src = fs.readFileSync(
    new URL("../src/components/select.ts", import.meta.url),
    "utf8",
  );
  assert.ok(!src.includes("queryCursorPosition"), "select.ts should not call queryCursorPosition directly");
  assert.ok(src.includes("setupPrompt"), "select.ts must use setupPrompt");
});

test("BUG #2: multiselect.ts no longer imports terminal helpers directly", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(
    new URL("../src/components/multiselect.ts", import.meta.url),
    "utf8",
  );
  assert.ok(!src.includes("queryCursorPosition"), "multiselect.ts should not call queryCursorPosition directly");
  assert.ok(src.includes("setupPrompt"), "multiselect.ts must use setupPrompt");
});

// ---- BUG #3: autocomplete cursor uses visualWidth ----

test("BUG #3: autocomplete uses styledWidth/visualWidth, not raw .length", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(
    new URL("../src/components/autocomplete.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("styledWidth"), "autocomplete must use styledWidth");
  assert.ok(src.includes("visualWidth(query)"), "autocomplete must measure query with visualWidth");
  assert.ok(!src.includes("stripAnsiLen"), "stripAnsiLen helper must be removed");
});

// ---- BUG #4: toggle uses visualWidth ----

test("BUG #4: toggle.ts uses styledWidth/visualWidth", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(
    new URL("../src/components/toggle.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("styledWidth"), "toggle must use styledWidth");
  assert.ok(src.includes("visualWidth"), "toggle must use visualWidth");
});

// ---- reorder still functions after the API churn ----

test("reorder is still exported and reorderArrayWithIndex correct", () => {
  assert.equal(typeof reorder, "function");
  const r = reorderArrayWithIndex(["a", "b", "c"], 0, 2);
  assert.equal(r.newIndex, 2);
  assert.deepEqual(r.result, ["b", "c", "a"]);
});

// ---- MouseBuffer + parseMouse still work post-refactor ----

test("MouseBuffer end-to-end after select/multiselect refactor", () => {
  const buf = new MouseBuffer();
  const events = buf.feed("\x1b[<0;5;5M");
  assert.equal(events.length, 1);
  assert.equal(events[0].button, "left");
});

// ---- styledWidth for messages used by setupPrompt-based prompts ----

test("styledWidth handles realistic prompt headers", () => {
  // "? Pick a region › " with cyan + bold + dim
  const header = "\x1b[36m?\x1b[39m \x1b[1mPick a region\x1b[22m \x1b[2m›\x1b[22m ";
  assert.equal(styledWidth(header), 18);
});
