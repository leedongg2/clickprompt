/**
 * CommonJS smoke test.
 *
 * Verifies that:
 *   1. `require("clickprompt")` resolves to the CJS build
 *   2. All public exports are present and callable
 *   3. Pure functions (parsers, helpers) work correctly under CJS
 *   4. Sub-path adapters (clickprompt/inquirer, /prompts) load
 *
 * Run with: node tests/cjs-smoke.cjs
 *
 * This file is intentionally CommonJS (.cjs) to exercise the CJS code
 * path. The rest of the test suite uses ESM.
 */

const assert = require("node:assert/strict");

// Resolve via package.json `exports.require` field.
const cp = require("../dist/cjs/index.js");
const inquirerAdapter = require("../dist/cjs/adapters/inquirer.js");
const promptsAdapter = require("../dist/cjs/adapters/prompts.js");

let passed = 0;
let failed = 0;
const pending = [];
function check(name, fn) {
  // Wrap so both sync throws AND async rejections get reported.
  // The old version called fn() inside a try/catch but never awaited
  // the returned Promise, so any async assertion silently passed
  // regardless of what the Promise did. We now queue async checks
  // for an awaited finalization at the bottom of the script.
  let result;
  try {
    result = fn();
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failed++;
    return;
  }
  if (result && typeof result.then === "function") {
    pending.push(
      result.then(
        () => {
          console.log(`  ✓ ${name}`);
          passed++;
        },
        (err) => {
          console.error(`  ✗ ${name}`);
          console.error(`    ${err && err.message ? err.message : err}`);
          failed++;
        },
      ),
    );
  } else {
    console.log(`  ✓ ${name}`);
    passed++;
  }
}

console.log("CJS smoke test\n");

check("require returns an object", () => {
  assert.equal(typeof cp, "object");
});

check("main prompts are functions", () => {
  for (const name of [
    "select",
    "multiselect",
    "text",
    "password",
    "number",
    "confirm",
    "autocomplete",
    "toggle",
    "reorder",
    "spinner",
  ]) {
    assert.equal(typeof cp[name], "function", `${name} missing`);
  }
});

check("decorations are functions", () => {
  for (const name of [
    "intro",
    "outro",
    "note",
    "log",
    "logSuccess",
    "logWarning",
    "logError",
  ]) {
    assert.equal(typeof cp[name], "function", `${name} missing`);
  }
});

check("low-level helpers are functions", () => {
  for (const name of [
    "parseMouse",
    "parseMouseAll",
    "stripMouse",
    "parseKey",
    "enableMouse",
    "disableMouse",
    "detectTerminal",
    "getMouseHint",
    "reorderArray",
    "reorderArrayWithIndex",
  ]) {
    assert.equal(typeof cp[name], "function", `${name} missing`);
  }
});

check("MouseBuffer is a class", () => {
  assert.equal(typeof cp.MouseBuffer, "function");
  const buf = new cp.MouseBuffer();
  assert.equal(typeof buf.feed, "function");
  assert.equal(typeof buf.consumeRemaining, "function");
});

check("CancelledError is throwable", () => {
  assert.equal(typeof cp.CancelledError, "function");
  try {
    throw new cp.CancelledError("test");
  } catch (e) {
    assert.equal(e.name, "CancelledError");
    assert.ok(e instanceof Error);
  }
});

check("parseMouse works under CJS", () => {
  const ev = cp.parseMouse("\x1b[<0;10;5M");
  assert.equal(ev.button, "left");
  assert.equal(ev.x, 10);
});

check("MouseBuffer state preservation under CJS", () => {
  const buf = new cp.MouseBuffer();
  assert.equal(buf.feed("\x1b[<0;5").length, 0);
  assert.equal(buf.feed(";5M").length, 1);
});

check("reorderArrayWithIndex returns new index", () => {
  const r = cp.reorderArrayWithIndex(["a", "b", "c"], 0, 2);
  assert.deepEqual(r.result, ["b", "c", "a"]);
  assert.equal(r.newIndex, 2);
});

check("detectTerminal works under CJS", () => {
  const info = cp.detectTerminal();
  assert.equal(typeof info.isTTY, "boolean");
  assert.equal(typeof info.canUseMouse, "boolean");
});

check("inquirer adapter exposes input/select/confirm/checkbox", () => {
  for (const name of ["input", "select", "confirm", "checkbox", "password", "number"]) {
    assert.equal(typeof inquirerAdapter[name], "function", `${name} missing`);
  }
});

check("prompts adapter is callable", () => {
  // Default export under CJS lands on .default or directly on module.
  const fn = promptsAdapter.default || promptsAdapter;
  assert.equal(typeof fn, "function");
});

check("non-TTY prompts throw a clear error", async () => {
  // Windows PowerShell에서는 stdin.isTTY === true라서
  // process.stdin 쓰면 throw 안 함. fake non-TTY stream 직접 주입.
  const { Readable, Writable } = require("node:stream");
  const fakeIn  = new Readable({ read() {} });  // isTTY undefined → false
  const fakeOut = new Writable({ write(_, __, cb) { cb(); } });

  await assert.rejects(
    () => cp.select({
      message: "x",
      options: [{ label: "a", value: 1 }],
      input: fakeIn,
      output: fakeOut,
    }),
    /TTY/,
  );
});

// Drain async checks before reporting. The old script exited
// immediately and never observed async pass/fail at all.
(async () => {
  await Promise.all(pending);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
