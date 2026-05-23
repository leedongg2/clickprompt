/**
 * Killer use case: replace `git rebase -i` with a drag-to-reorder UI.
 *
 * Single reorder() call drives the whole flow — drag commits to reorder,
 * hit a hotkey on a row to change its action (pick / squash / drop / …),
 * Enter to confirm. No vim, no cryptic format.
 *
 * Demo runs on fake commits. For real usage as a GIT_SEQUENCE_EDITOR,
 * see examples/git-rebase-editor.js.
 */

import { reorder, intro, outro } from "../dist/esm/index.js";

intro("git rebase (interactive)");

// Pretend these came from `git log --oneline HEAD~6..HEAD`.
const commits = [
  { label: "abc1234 fix typo in README",       value: "abc1234", locked: true, hint: "base — pinned" },
  { label: "def5678 feat: add login flow",     value: "def5678" },
  { label: "ghi9012 wip: experimenting",       value: "ghi9012" },
  { label: "jkl3456 feat: add password reset", value: "jkl3456" },
  { label: "mno7890 chore: bump deps",         value: "mno7890" },
  { label: "pqr2468 feat: 2FA support",        value: "pqr2468" },
];

const plan = await reorder({
  message: "Reorder commits (oldest first)",
  items: commits,
  actions: [
    { key: "p", name: "pick",    color: "green" },
    { key: "r", name: "reword",  color: "yellow" },
    { key: "e", name: "edit",    color: "cyan" },
    { key: "s", name: "squash",  color: "magenta" },
    { key: "f", name: "fixup",   color: "blue" },
    { key: "d", name: "drop",    color: "red", strike: true },
  ],
});

console.log("\nRebase plan:");
for (const step of plan) {
  console.log(`  ${step.action.padEnd(7)} ${step.value}`);
}

console.log("\nWould run:");
console.log(`  GIT_SEQUENCE_EDITOR='node examples/git-rebase-editor.js' \\`);
console.log(`    git rebase -i ${commits[0].value}~1`);

outro("Rebase plan ready.");
