#!/usr/bin/env node
/**
 * Cross-platform test runner.
 *
 * `node --test tests/*.test.js` works on Unix shells but Windows cmd
 * doesn't expand globs the same way, and `node --test <dir>` doesn't
 * recursively pick up *.test.js files. Resolving the file list in JS
 * sidesteps both — runs identically on Linux, macOS, and Windows.
 */

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";

const dir = process.argv[2] ?? "tests";
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".test.js"))
  .map((f) => join(dir, f))
  .sort();

if (files.length === 0) {
  console.error(`No *.test.js files found in ${dir}/`);
  process.exit(1);
}

const child = spawn(process.execPath, ["--test", ...files], {
  stdio: "inherit",
});
child.on("exit", (code) => process.exit(code ?? 1));
