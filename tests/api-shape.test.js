/**
 * API shape & error-handling sanity tests.
 *
 * We can't drive the interactive parts in unit tests, but we CAN verify:
 *   - all prompts throw clearly on empty options / non-TTY
 *   - all adapters are importable
 *   - the spinner can start/stop without throwing even off a TTY
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import * as cp from "../dist/esm/index.js";

test("select() rejects empty options", async () => {
  await assert.rejects(
    () => cp.select({ message: "x", options: [] }),
    /must not be empty|requires an interactive TTY/,
  );
});

test("multiselect() rejects empty options", async () => {
  await assert.rejects(
    () => cp.multiselect({ message: "x", options: [] }),
    /must not be empty|requires an interactive TTY/,
  );
});

test("autocomplete() rejects empty options", async () => {
  await assert.rejects(
    () => cp.autocomplete({ message: "x", options: [] }),
    /must not be empty|requires an interactive TTY/,
  );
});

test("reorder() rejects empty options", async () => {
  await assert.rejects(
    () => cp.reorder({ message: "x", options: [] }),
    /must not be empty|requires an interactive TTY/,
  );
});

test("reorder() accepts items[] alias", async () => {
  // Will fail with non-TTY error in this environment, but should pass
  // the empty-check (since items is provided).
  await assert.rejects(
    () => cp.reorder({ message: "x", items: [{ label: "a", value: 1 }] }),
    /requires an interactive TTY/,
  );
});

test("setupPrompt-using prompts throw clearly when stdin is not a TTY", async () => {
  // In the test runner stdin is typically not a TTY; verify we get a
  // helpful error rather than a cryptic crash.
  await assert.rejects(
    () =>
      cp.select({
        message: "x",
        options: [{ label: "a", value: 1 }],
      }),
    /requires an interactive TTY/,
  );
});

test("spinner: starting and stopping does not throw off a TTY", () => {
  const s = cp.spinner();
  assert.equal(s.isActive(), false);
  // Don't actually start the interval (would hold the test runner open);
  // just verify the API contract.
  s.stop("done"); // stop without start is a no-op
  assert.equal(s.isActive(), false);
});

test("detectTerminal returns sane info in test env", () => {
  const info = cp.detectTerminal();
  assert.equal(typeof info.isTTY, "boolean");
  assert.equal(typeof info.canUseMouse, "boolean");
  // In a non-TTY test env, mouse must not be considered usable.
  if (!info.isTTY) {
    assert.equal(info.canUseMouse, false);
  }
});

test("decorations: intro/outro/log don't throw", () => {
  // They just write to stdout. Should never throw.
  assert.doesNotThrow(() => {
    cp.intro("test");
    cp.log("a log line");
    cp.logSuccess("success");
    cp.logWarning("warn");
    cp.logError("error");
    cp.note("body", "Title");
    cp.outro("done");
  });
});

test("CancelledError has correct name and is instanceof Error", () => {
  const err = new cp.CancelledError("custom message");
  assert.equal(err.name, "CancelledError");
  assert.equal(err.message, "custom message");
  assert.ok(err instanceof Error);
});
