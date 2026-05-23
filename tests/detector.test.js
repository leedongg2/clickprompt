import { test } from "node:test";
import assert from "node:assert/strict";
import { detectTerminal, getMouseHint } from "../dist/esm/detector.js";

test("detectTerminal returns expected shape", () => {
  const info = detectTerminal();
  assert.equal(typeof info.isTTY, "boolean");
  assert.equal(typeof info.isCI, "boolean");
  assert.equal(typeof info.canUseMouse, "boolean");
  assert.equal(typeof info.isTmux, "boolean");
  assert.equal(typeof info.isSSH, "boolean");
  assert.equal(typeof info.termProgram, "string");
});

test("CI env disables mouse", () => {
  const old = process.env.CI;
  process.env.CI = "true";
  try {
    const info = detectTerminal();
    assert.equal(info.isCI, true);
    assert.equal(info.canUseMouse, false);
  } finally {
    if (old === undefined) delete process.env.CI;
    else process.env.CI = old;
  }
});

test("getMouseHint returns string in tmux", () => {
  const info = { ...detectTerminal(), canUseMouse: true, isTmux: true };
  const hint = getMouseHint(info);
  assert.ok(hint);
  assert.match(hint, /tmux/i);
});

test("getMouseHint returns null when mouse unsupported", () => {
  const info = { ...detectTerminal(), canUseMouse: false };
  assert.equal(getMouseHint(info), null);
});
