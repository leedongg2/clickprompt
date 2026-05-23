/**
 * Regression tests for internal/list-helpers: clampValid, firstEnabled,
 * stepIndex. These power every list-style prompt (select, multiselect,
 * autocomplete), so a crash here surfaces as a hard failure with no
 * actionable error for the user.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampValid,
  firstEnabled,
  stepIndex,
} from "../dist/esm/internal/list-helpers.js";

const OPTS = [
  { label: "a", value: 1 },
  { label: "b", value: 2 },
  { label: "c", value: 3 },
];

const WITH_DISABLED = [
  { label: "a", value: 1, disabled: true },
  { label: "b", value: 2 },
  { label: "c", value: 3, disabled: true },
];

test("clampValid: in-range index returns as-is", () => {
  assert.equal(clampValid(OPTS, 1), 1);
});

test("clampValid: negative index clamps to 0", () => {
  assert.equal(clampValid(OPTS, -5), 0);
});

test("clampValid: too-large index clamps to last", () => {
  assert.equal(clampValid(OPTS, 99), 2);
});

test("clampValid: NaN initial coerces to 0 (no crash)", () => {
  // Reproduces the bug: passing NaN (common from `parseInt(undefined)`
  // or an empty env var) used to throw "Cannot read properties of
  // undefined (reading 'disabled')" because Math.max/min propagate NaN.
  assert.equal(clampValid(OPTS, NaN), 0);
});

test("clampValid: ±Infinity coerce cleanly", () => {
  assert.equal(clampValid(OPTS, Infinity), 2);
  assert.equal(clampValid(OPTS, -Infinity), 0);
});

test("clampValid: skips a leading disabled row", () => {
  assert.equal(clampValid(WITH_DISABLED, 0), 1);
});

test("firstEnabled: walks forward past disabled", () => {
  assert.equal(firstEnabled(WITH_DISABLED, 0, 1), 1);
});

test("firstEnabled: walks backward past disabled", () => {
  assert.equal(firstEnabled(WITH_DISABLED, 2, -1), 1);
});

test("firstEnabled: returns null when nothing enabled in direction", () => {
  const allDisabled = OPTS.map((o) => ({ ...o, disabled: true }));
  assert.equal(firstEnabled(allDisabled, 0, 1), null);
});

test("stepIndex: simple forward move", () => {
  assert.equal(stepIndex(OPTS, 0, 1, false), 1);
});

test("stepIndex: stays at boundary without loop", () => {
  assert.equal(stepIndex(OPTS, 2, 1, false), 2);
});

test("stepIndex: wraps with loop", () => {
  assert.equal(stepIndex(OPTS, 2, 1, true), 0);
});

test("stepIndex: skips disabled rows on the way", () => {
  // 0 disabled, 1 enabled, 2 disabled → from 1 going +1, with loop,
  // we should wrap and land back on 1 (only enabled row).
  assert.equal(stepIndex(WITH_DISABLED, 1, 1, true), 1);
});

test("stepIndex: NaN `from` coerces to 0 (no crash)", () => {
  // Regression: same NaN pathology as clampValid. `let i = NaN; next = i + dir`
  // stays NaN forever, every comparison fails, opts[NaN] crashes.
  assert.equal(stepIndex(OPTS, NaN, 1, false), 1);
});

test("stepIndex: delta=0 returns from unchanged", () => {
  assert.equal(stepIndex(OPTS, 1, 0, false), 1);
});
