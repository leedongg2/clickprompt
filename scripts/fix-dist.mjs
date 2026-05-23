#!/usr/bin/env node
/**
 * Post-build step: write a CommonJS marker into dist/cjs so Node
 * interprets the `.js` files there as CJS even though the project
 * root has `"type": "module"`.
 *
 * Also writes an ESM marker into dist/esm for symmetry / explicitness.
 */

import { writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

const cjsDir = resolve(root, "dist/cjs");
const esmDir = resolve(root, "dist/esm");

if (existsSync(cjsDir)) {
  writeFileSync(
    resolve(cjsDir, "package.json"),
    JSON.stringify({ type: "commonjs" }, null, 2) + "\n",
  );
  console.log("wrote dist/cjs/package.json (type: commonjs)");
} else {
  console.warn("dist/cjs not found — skip CJS marker");
}

if (existsSync(esmDir)) {
  writeFileSync(
    resolve(esmDir, "package.json"),
    JSON.stringify({ type: "module" }, null, 2) + "\n",
  );
  console.log("wrote dist/esm/package.json (type: module)");
} else {
  console.warn("dist/esm not found — skip ESM marker");
}
