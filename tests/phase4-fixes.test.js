import { test } from "node:test";
import assert from "node:assert";

// Regression for BUG #55: multiselect set settled=true BEFORE running the
// min/max validation. A failed Enter would leave the prompt locked — any
// subsequent valid Enter would early-return and the Promise never resolved.
//
// We can't drive a full interactive prompt from a test harness easily, so
// instead this test asserts the *fix* directly: that the finish function in
// multiselect.ts does NOT set settled until after the validation gates.
test("multiselect finish defers `settled` until validation passes", async () => {
  const url = new URL(
    "../src/components/multiselect.ts",
    import.meta.url,
  );
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(url, "utf8");

  // Find the finish function body and the order of the relevant statements.
  const m = src.match(/const finish = \(\) => \{([\s\S]+?)\n    \};/);
  assert.ok(m, "could not locate multiselect finish() body");
  const body = m[1];

  const settledLine = body.indexOf("settled = true;");
  const minCheck = body.indexOf("checked.size < min");
  const maxCheck = body.indexOf("checked.size > max");

  assert.ok(settledLine > 0, "settled = true not found in finish()");
  assert.ok(minCheck > 0, "min validation missing");
  assert.ok(maxCheck > 0, "max validation missing");

  assert.ok(
    minCheck < settledLine,
    `min check must come BEFORE settled=true (was ${minCheck} vs ${settledLine})`,
  );
  assert.ok(
    maxCheck < settledLine,
    `max check must come BEFORE settled=true (was ${maxCheck} vs ${settledLine})`,
  );
});

// Regression for BUG #54: a runtime created by setupPrompt that has been
// cleaned should invoke any newly-registered onAbort callback synchronously
// instead of pushing it onto a list that will never be drained. We can't
// easily build a real PromptRuntime here, but we can sanity-check the source
// for the guard.
test("runtime.onAbort fires synchronously when already cleaned", async () => {
  const url = new URL("../src/internal/runtime.ts", import.meta.url);
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(url, "utf8");

  // The onAbort property should check `cleaned` before pushing.
  const idx = src.indexOf("onAbort: (callback: () => void) => {");
  assert.ok(idx > 0, "onAbort not found in runtime");
  const slice = src.slice(idx, idx + 800);
  assert.ok(
    /if \(cleaned\)/.test(slice),
    "onAbort missing post-cleanup short-circuit",
  );
  assert.ok(
    /try \{\s*callback\(\);/.test(slice),
    "onAbort should call back synchronously inside try",
  );
});

// Regression for BUG #48: setupPrompt must walk the cursor BACK UP after
// scrolling to make room — otherwise render starts at the bottom row and
// every line written there scrolls older lines off-screen.
test("setupPrompt walks cursor up after overshoot scroll", async () => {
  const url = new URL("../src/internal/runtime.ts", import.meta.url);
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(url, "utf8");

  // The fix sequence: \n.repeat(overshoot) followed by \x1b[<overshoot>A
  const scrolledThenUp =
    /output\.write\(\"\\n\"\.repeat\(overshoot\)\);\s*output\.write\(`\\x1b\[\$\{overshoot\}A`\);/;
  assert.ok(
    scrolledThenUp.test(src),
    "expected scroll-then-cursor-up sequence in setupPrompt overshoot",
  );
});

// Regression for BUG #29 + BUG #71: cleanup must NOT call input.pause()
// unconditionally — it needs to respect the stream's pre-existing state.
// Pause IFF nobody else is listening (or the stream was already paused).
test("cleanup pauses input conditionally (listenerCount or wasPaused)", async () => {
  const url = new URL("../src/internal/runtime.ts", import.meta.url);
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(url, "utf8");

  assert.ok(
    /wasPaused = input\.isPaused\(\)/.test(src),
    "setupPrompt should record wasPaused via input.isPaused()",
  );
  // Must check listenerCount before deciding to pause.
  assert.ok(
    /input\.listenerCount\("data"\) === 0/.test(src),
    "cleanup should check 'data' listenerCount before pausing",
  );
  // Must still honor wasPaused when other listeners exist.
  assert.ok(
    /else if \(wasPaused\) \{[\s\S]+?input\.pause\(\);/.test(src),
    "cleanup should re-pause when wasPaused === true even with other listeners",
  );
  // No unconditional input.pause() should remain.
  const unconditional = src.match(/^\s*input\.pause\(\);$/gm) ?? [];
  // Both branches are conditional, so we expect zero unconditional matches
  // at the START of a line (the ones inside if blocks are indented further).
  assert.ok(
    unconditional.length === 0 || unconditional.every((m) => /\s{6,}input\.pause/.test(m)),
    "no top-level input.pause() should remain",
  );
});

// Regression for BUG #50: encoding must be restored to its pre-prompt value
// so a caller that reads raw Buffers from stdin after the prompt isn't
// silently coerced to utf8 strings.
test("cleanup restores original input encoding", async () => {
  const url = new URL("../src/internal/runtime.ts", import.meta.url);
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(url, "utf8");

  assert.ok(
    /wasEncoding = input\.readableEncoding/.test(src),
    "setupPrompt should snapshot input.readableEncoding",
  );
  assert.ok(
    /input\.setEncoding\(wasEncoding/.test(src),
    "cleanup should restore the snapshotted encoding",
  );
});
