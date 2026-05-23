import { test } from "node:test";
import assert from "node:assert/strict";
import * as inquirerAdapter from "../dist/esm/adapters/inquirer.js";
import promptsAdapter from "../dist/esm/adapters/prompts.js";
import * as main from "../dist/esm/index.js";

test("inquirer adapter exports expected functions", () => {
  assert.equal(typeof inquirerAdapter.input, "function");
  assert.equal(typeof inquirerAdapter.password, "function");
  assert.equal(typeof inquirerAdapter.select, "function");
  assert.equal(typeof inquirerAdapter.checkbox, "function");
  assert.equal(typeof inquirerAdapter.confirm, "function");
  assert.equal(typeof inquirerAdapter.number, "function");
});

test("prompts adapter is callable", () => {
  assert.equal(typeof promptsAdapter, "function");
});

test("main index exports all prompts", () => {
  const expected = [
    "select",
    "multiselect",
    "text",
    "password",
    "number",
    "confirm",
    "autocomplete",
    "toggle",
    "spinner",
    "reorder",
    "reorderArray",
    "intro",
    "outro",
    "note",
    "log",
    "logSuccess",
    "logWarning",
    "logError",
    "CancelledError",
    "detectTerminal",
    "getMouseHint",
    "parseMouse",
    "parseMouseAll",
    "stripMouse",
    "enableMouse",
    "disableMouse",
    "hideCursor",
    "showCursor",
    "clearLines",
    "queryCursorPosition",
    "getTermSize",
    "parseKey",
  ];
  for (const name of expected) {
    assert.ok(name in main, `Missing export: ${name}`);
  }
});

test("CancelledError is throwable and identifiable", () => {
  try {
    throw new main.CancelledError();
  } catch (err) {
    assert.ok(err instanceof main.CancelledError);
    assert.equal(err.name, "CancelledError");
    assert.equal(err.message, "Prompt cancelled");
  }
});

// Regression: BUG #38. The inquirer adapter used to silently drop the
// `transformer` option, so users migrating from inquirer would lose
// custom display logic without warning. We now throw a helpful error
// instead — verifies that explicitly.
test("inquirer.input rejects unsupported `transformer` option loudly", () => {
  assert.throws(
    () =>
      inquirerAdapter.input({
        message: "name",
        transformer: (s) => s.toUpperCase(),
      }),
    /transformer/i,
    "inquirer.input should throw when transformer is passed",
  );
});
