/**
 * Regression tests for the third hunting round:
 *   BUG #16: text/password/number force mouse OFF
 *   BUG #17: abort signal rejects the prompt Promise (not just cleanup)
 *   BUG #18: setupPrompt early-aborts before raw mode
 *   BUG #25: select/multiselect reject all-disabled options
 *   BUG #26: multiselect rejects impossible min/max ranges
 *   BUG #27: number rejects max < min
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  select,
  multiselect,
  number,
  CancelledError,
} from "../dist/esm/index.js";

// ---- BUG #16: mouse OFF for text-based prompts ----

test("BUG #16: text.ts forces useMouse: false", () => {
  const src = readFileSync(
    new URL("../src/components/text.ts", import.meta.url),
    "utf8",
  );
  assert.ok(
    src.includes("useMouse: false"),
    "text must explicitly disable mouse mode",
  );
});

// ---- BUG #17: abort callback infrastructure ----

test("BUG #17: PromptRuntime exposes onAbort", () => {
  const src = readFileSync(
    new URL("../src/internal/runtime.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("onAbort"), "runtime must expose onAbort");
  assert.ok(
    src.includes("abortCallbacks"),
    "runtime must track abort callbacks",
  );
});

test("BUG #17: every interactive prompt registers rt.onAbort", () => {
  const components = [
    "text", "confirm", "toggle", "select", "multiselect",
    "autocomplete", "reorder",
  ];
  for (const name of components) {
    const src = readFileSync(
      new URL(`../src/components/${name}.ts`, import.meta.url),
      "utf8",
    );
    assert.ok(
      src.includes("rt.onAbort"),
      `${name}.ts must register rt.onAbort to reject on signal abort`,
    );
  }
});

// ---- BUG #18: early abort throw ----

test("BUG #18: setupPrompt throws CancelledError on pre-aborted signal", async () => {
  const { setupPrompt, CancelledError: CE } = await import(
    "../dist/esm/internal/runtime.js"
  );
  const controller = new AbortController();
  controller.abort();
  try {
    await setupPrompt(1, { signal: controller.signal });
    assert.fail("expected setupPrompt to throw");
  } catch (err) {
    assert.ok(err instanceof CE, `expected CancelledError, got ${err.constructor.name}`);
  }
});

// ---- BUG #25: all-disabled options guard ----

test("BUG #25: select throws when every option is disabled", async () => {
  try {
    await select({
      message: "x",
      options: [
        { label: "a", value: 1, disabled: true },
        { label: "b", value: 2, disabled: true },
      ],
    });
    assert.fail("expected throw");
  } catch (err) {
    assert.match(err.message, /every option is disabled/);
  }
});

test("BUG #25: multiselect throws when every option is disabled", async () => {
  try {
    await multiselect({
      message: "x",
      options: [
        { label: "a", value: 1, disabled: true },
      ],
    });
    assert.fail("expected throw");
  } catch (err) {
    assert.match(err.message, /every option is disabled/);
  }
});

// ---- BUG #26: multiselect impossible min/max ----

test("BUG #26: multiselect throws when min > enabled options", async () => {
  try {
    await multiselect({
      message: "x",
      options: [
        { label: "a", value: 1 },
        { label: "b", value: 2 },
      ],
      min: 5,
    });
    assert.fail("expected throw");
  } catch (err) {
    assert.match(err.message, /min=5 exceeds enabled options/);
  }
});

test("BUG #26: multiselect throws when max < min", async () => {
  try {
    await multiselect({
      message: "x",
      options: [
        { label: "a", value: 1 },
        { label: "b", value: 2 },
      ],
      min: 2,
      max: 1,
    });
    assert.fail("expected throw");
  } catch (err) {
    assert.match(err.message, /max=1 must be >= min=2/);
  }
});

test("BUG #26: multiselect throws when min < 0", async () => {
  try {
    await multiselect({
      message: "x",
      options: [{ label: "a", value: 1 }],
      min: -1,
    });
    assert.fail("expected throw");
  } catch (err) {
    assert.match(err.message, /min=-1 must be >= 0/);
  }
});

// ---- BUG #27: number max < min ----

test("BUG #27: number throws when max < min", async () => {
  try {
    await number({ message: "x", min: 10, max: 5 });
    assert.fail("expected throw");
  } catch (err) {
    assert.match(err.message, /max=5 must be >= min=10/);
  }
});

// ---- Decorations / runtime SIGWINCH integration ----

test("PromptRuntime declares onResize AND onAbort", () => {
  const src = readFileSync(
    new URL("../src/internal/runtime.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("onResize: (callback: () => void) => void"));
  assert.ok(src.includes("onAbort: (callback: () => void) => void"));
});

// ---- CancelledError shape ----

test("CancelledError has the expected name", () => {
  const err = new CancelledError("Aborted");
  assert.equal(err.name, "CancelledError");
  assert.equal(err.message, "Aborted");
  assert.ok(err instanceof Error);
});
