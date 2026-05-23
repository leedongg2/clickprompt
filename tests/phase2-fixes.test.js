/**
 * Regression tests for the second hunting round.
 *
 *   - confirm/toggle/autocomplete/reorder now use MouseBuffer (split-safe)
 *   - decorations accept optional WriteStream
 *   - PromptRuntime.onResize callback exists
 *   - spinner has SIGINT cleanup
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spinner, intro, outro, note, log, logSuccess, logWarning, logError } from "../dist/esm/index.js";

// ---- All interactive prompts now use MouseBuffer ----

test("confirm.ts uses MouseBuffer (split-safe mouse parsing)", () => {
  const src = readFileSync(
    new URL("../src/components/confirm.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("MouseBuffer"), "confirm must use MouseBuffer");
  assert.ok(!src.includes("parseMouseAll"), "confirm should no longer use stateless parseMouseAll");
});

test("toggle.ts uses MouseBuffer", () => {
  const src = readFileSync(
    new URL("../src/components/toggle.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("MouseBuffer"), "toggle must use MouseBuffer");
});

test("autocomplete.ts uses MouseBuffer", () => {
  const src = readFileSync(
    new URL("../src/components/autocomplete.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("MouseBuffer"), "autocomplete must use MouseBuffer");
});

test("reorder.ts uses MouseBuffer", () => {
  const src = readFileSync(
    new URL("../src/components/reorder.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("MouseBuffer"), "reorder must use MouseBuffer");
});

// ---- Decorations accept custom streams ----

test("decorations.ts intro/outro accept optional stream", () => {
  // Capture into a fake stream
  let captured = "";
  const fakeStream = {
    write(chunk) {
      captured += chunk;
    },
  };
  intro("test-app", fakeStream);
  outro("done", fakeStream);
  assert.ok(captured.includes("test-app"));
  assert.ok(captured.includes("done"));
});

test("decorations.ts log/note write to custom stream", () => {
  let captured = "";
  const fakeStream = { write(chunk) { captured += chunk; } };
  log("hello", fakeStream);
  logSuccess("yay", fakeStream);
  logWarning("careful", fakeStream);
  logError("oops", fakeStream);
  note("body line 1\nbody line 2", "Title", fakeStream);
  assert.ok(captured.includes("hello"));
  assert.ok(captured.includes("yay"));
  assert.ok(captured.includes("careful"));
  assert.ok(captured.includes("oops"));
  assert.ok(captured.includes("Title"));
  assert.ok(captured.includes("body line 1"));
});

// ---- PromptRuntime exposes onResize ----

test("PromptRuntime declares onResize in its TypeScript interface", () => {
  const src = readFileSync(
    new URL("../src/internal/runtime.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("onResize"), "runtime must expose onResize");
  assert.ok(src.includes(`output.on("resize"`), "runtime must listen for resize events");
});

// ---- Spinner has SIGINT cleanup path ----

test("spinner.ts registers SIGINT cleanup", () => {
  const src = readFileSync(
    new URL("../src/components/spinner.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("SIGINT"), "spinner must handle SIGINT");
  assert.ok(src.includes("sigintHandler"), "spinner must keep a named sigint handler");
});

test("spinner: start without stop, then stop again, is idempotent", () => {
  const s = spinner();
  // Don't actually start — that would hold the event loop.
  s.stop(); // before start = no-op
  s.stop(); // double-stop = no-op
  assert.equal(s.isActive(), false);
});

// ---- exit-hooks module exists ----

test("exit-hooks.ts provides installExitHooks with detach", () => {
  const src = readFileSync(
    new URL("../src/internal/exit-hooks.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes("installExitHooks"));
  assert.ok(src.includes("detach"));
  // uncaught exception must be re-thrown so the process actually dies
  assert.ok(src.includes("setImmediate"), "uncaughtException must re-throw via setImmediate");
});

// ---- index exports visualWidth / styledWidth / stripAnsi ----

test("string-width utilities are part of the public API", async () => {
  const mod = await import("../dist/esm/index.js");
  assert.equal(typeof mod.visualWidth, "function");
  assert.equal(typeof mod.styledWidth, "function");
  assert.equal(typeof mod.stripAnsi, "function");
});
