/**
 * Real-world reorder() use case: replace `git rebase -i`.
 *
 * The base commit is locked (can't be reordered — it's the merge base).
 * Other commits can be dragged into any order.
 *
 * Try it:
 *   • Click and drag commit rows to reorder
 *   • Notice the 🔒 base commit cannot be grabbed and blocks dragging across it
 *   • Press "r" to reset to original chronological order
 */

import { reorder, CancelledError } from "../dist/esm/index.js";

const fakeGitLog = [
  { sha: "a1b2c3d", subject: "Initial commit",         isBase: true  },
  { sha: "e4f5a6b", subject: "Add user authentication",  isBase: false },
  { sha: "c7d8e9f", subject: "Fix typo in README",       isBase: false },
  { sha: "0a1b2c3", subject: "Refactor database layer",  isBase: false },
  { sha: "d4e5f6a", subject: "Add tests for auth",       isBase: false },
  { sha: "7b8c9d0", subject: "Update dependencies",      isBase: false },
];

try {
  const ordered = await reorder({
    message: "Reorder commits (oldest first, base is locked)",
    items: fakeGitLog.map((c) => ({
      label: `${c.sha} ${c.subject}`,
      value: c.sha,
      locked: c.isBase,
    })),
  });

  console.log("\nNew commit order:");
  ordered.forEach((sha, i) => {
    const commit = fakeGitLog.find((c) => c.sha === sha);
    console.log(`  ${i + 1}. ${sha} ${commit?.subject}`);
  });
  console.log("\nWould run: git rebase -i with this order");
} catch (err) {
  if (err instanceof CancelledError) {
    console.log("(cancelled — original order preserved)");
    process.exit(130);
  }
  throw err;
}
