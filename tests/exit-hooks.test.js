/**
 * Verify the process exit hooks:
 *   - detach() removes all listeners and is idempotent
 *   - uncaughtException re-throws so the process actually crashes
 *     (no zombie state after the cleanup runs)
 *
 * The uncaughtException test is run as a subprocess because re-throwing
 * inside the listener crashes whichever process is running, which we
 * don't want for the main test runner.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { installExitHooks } from "../dist/esm/internal/exit-hooks.js";

test("installExitHooks: returns a handle with detach()", () => {
  const hooks = installExitHooks(() => {});
  assert.equal(typeof hooks.detach, "function");
  hooks.detach();
});

test("installExitHooks: detach is idempotent", () => {
  const hooks = installExitHooks(() => {});
  hooks.detach();
  hooks.detach(); // should not throw
  hooks.detach();
});

test("installExitHooks: detach actually removes listeners", () => {
  const before = {
    exit: process.listenerCount("exit"),
    uncaught: process.listenerCount("uncaughtException"),
    sigterm: process.listenerCount("SIGTERM"),
    sigint: process.listenerCount("SIGINT"),
    rejection: process.listenerCount("unhandledRejection"),
  };

  const hooks = installExitHooks(() => {});

  assert.equal(process.listenerCount("exit"), before.exit + 1);
  assert.equal(process.listenerCount("uncaughtException"), before.uncaught + 1);
  assert.equal(process.listenerCount("SIGTERM"), before.sigterm + 1);
  assert.equal(process.listenerCount("SIGINT"), before.sigint + 1);
  assert.equal(
    process.listenerCount("unhandledRejection"),
    before.rejection + 1,
  );

  hooks.detach();

  assert.equal(process.listenerCount("exit"), before.exit);
  assert.equal(process.listenerCount("uncaughtException"), before.uncaught);
  assert.equal(process.listenerCount("SIGTERM"), before.sigterm);
  assert.equal(process.listenerCount("SIGINT"), before.sigint);
  assert.equal(process.listenerCount("unhandledRejection"), before.rejection);
});

test("installExitHooks: uncaughtException runs cleanup and re-throws (no zombie)", () => {
  // Spawn a child node process that registers hooks and throws.
  // The child should exit with a non-zero code (crash), not hang.
  // Use pathToFileURL so Windows paths (C:\Users\...) become valid
  // file:// URLs — Node's ESM loader rejects raw drive-letter paths.
  const modulePath = pathToFileURL(
    `${process.cwd()}/dist/esm/internal/exit-hooks.js`,
  ).href;
  const script = `
    import { installExitHooks } from ${JSON.stringify(modulePath)};
    installExitHooks(() => process.stderr.write("CLEANUP_RAN\\n"));
    setImmediate(() => { throw new Error("test crash"); });
    setTimeout(() => {
      process.stderr.write("ZOMBIE\\n");
      process.exit(99);
    }, 500);
  `;

  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    timeout: 3000,
  });

  // Should crash (non-zero) but NOT with exit code 99 (zombie path).
  assert.notEqual(result.status, 0, "process should have crashed");
  assert.notEqual(result.status, 99, "process became a zombie!");

  // Cleanup ran.
  assert.ok(
    result.stderr.includes("CLEANUP_RAN"),
    `expected cleanup to run, stderr was: ${result.stderr}`,
  );
  // Zombie path NOT taken.
  assert.ok(
    !result.stderr.includes("ZOMBIE"),
    `process did not crash — went down zombie path`,
  );
  // The original error message is visible (default Node crash handler).
  assert.ok(
    result.stderr.includes("test crash"),
    "expected the original error to be printed",
  );
});
