/**
 * reorder() demo — clickprompt's signature feature.
 *
 * Try it:
 *   • Click and drag any row up or down
 *   • Or use ↑/↓ to highlight, Space to pick up, ↑/↓ to move, Space to drop
 *   • "r" resets to original order
 *   • Enter confirms, Esc cancels
 */

import { reorder, CancelledError } from "../dist/esm/index.js";

try {
  const pipeline = await reorder({
    message: "Order the CI/CD pipeline stages",
    options: [
      { label: "Install dependencies", value: "install" },
      { label: "Lint",                  value: "lint",   hint: "ESLint + Prettier" },
      { label: "Type check",            value: "types",  hint: "tsc --noEmit" },
      { label: "Unit tests",            value: "test",   hint: "vitest run" },
      { label: "Build",                 value: "build" },
      { label: "Integration tests",     value: "e2e",    hint: "playwright" },
      { label: "Deploy to staging",     value: "stage" },
      { label: "Smoke tests",           value: "smoke" },
      { label: "Deploy to production",  value: "prod" },
    ],
  });

  console.log("\nFinal pipeline order:");
  pipeline.forEach((step, i) => {
    console.log(`  ${i + 1}. ${step}`);
  });
} catch (err) {
  if (err instanceof CancelledError) {
    console.log("(cancelled)");
    process.exit(130);
  }
  throw err;
}
