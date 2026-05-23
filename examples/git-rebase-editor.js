#!/usr/bin/env node
/**
 * Drop-in GIT_SEQUENCE_EDITOR — replaces vim for interactive rebases.
 *
 * Usage:
 *   GIT_SEQUENCE_EDITOR='node /abs/path/to/git-rebase-editor.js' \
 *     git rebase -i HEAD~10
 *
 * Or set it permanently:
 *   git config --global sequence.editor 'node /abs/path/to/git-rebase-editor.js'
 *
 * How it works:
 *   - git invokes this with the rebase todo file path as argv[2]
 *   - We parse the existing `pick <sha> <subject>` lines
 *   - clickprompt's reorder() with actions lets the user drag rows and
 *     toggle per-commit actions (pick / reword / edit / squash / fixup / drop)
 *   - We write the result back to the same file in git's todo format
 *   - git then executes the plan
 */

import { readFileSync, writeFileSync } from "node:fs";
import { reorder, intro, outro, CancelledError } from "../dist/esm/index.js";

const todoPath = process.argv[2];
if (!todoPath) {
  console.error("git-rebase-editor: expected todo file path as argv[2]");
  process.exit(1);
}

const raw = readFileSync(todoPath, "utf8");

/**
 * git todo lines look like:
 *   pick abc1234 fix typo
 *   reword def5678 feat: add login
 *   # … help text starting with `#`
 *
 * Empty lines and comments are stripped. We preserve the original
 * order so the user sees the rebase as git planned it.
 */
const ACTION_LINE = /^(pick|p|reword|r|edit|e|squash|s|fixup|f|drop|d)\s+([0-9a-f]+)\s+(.*)$/i;
const SHORT_TO_LONG = {
  p: "pick",   pick: "pick",
  r: "reword", reword: "reword",
  e: "edit",   edit: "edit",
  s: "squash", squash: "squash",
  f: "fixup",  fixup: "fixup",
  d: "drop",   drop: "drop",
};

const lines = raw.split(/\r?\n/);
const commits = [];
const trailing = []; // comments/help text we'll re-attach when writing

let hitFirstComment = false;
for (const line of lines) {
  if (!line.trim()) {
    if (hitFirstComment) trailing.push(line);
    continue;
  }
  if (line.startsWith("#")) {
    hitFirstComment = true;
    trailing.push(line);
    continue;
  }
  const m = line.match(ACTION_LINE);
  if (m) {
    commits.push({
      label: `${m[2].slice(0, 7)} ${m[3]}`,
      value: { sha: m[2], subject: m[3] },
      action: SHORT_TO_LONG[m[1].toLowerCase()],
    });
  } else {
    // Unknown line type (e.g., `exec`, `label`, `merge`). Pass through
    // untouched at the original position would be complex — for now,
    // refuse to handle todo files we can't fully understand.
    console.error(
      `git-rebase-editor: unsupported todo line: ${JSON.stringify(line)}`,
    );
    console.error("Falling back to git's default editor.");
    process.exit(1);
  }
}

if (commits.length === 0) {
  // Nothing to do — write the file back unchanged so git proceeds.
  process.exit(0);
}

intro(`git rebase — ${commits.length} commit${commits.length === 1 ? "" : "s"}`);

let plan;
try {
  plan = await reorder({
    message: "Edit the rebase plan",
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
} catch (err) {
  if (err instanceof CancelledError) {
    // Cancelling the editor with an empty plan tells git to abort the
    // rebase cleanly. Easiest way: truncate the file.
    writeFileSync(todoPath, "");
    console.error("(rebase cancelled)");
    process.exit(0);
  }
  throw err;
}

// Write the new todo. Drops are simply omitted from the output —
// git's format doesn't have a `drop` keyword in older versions, and
// omission has identical semantics.
const out = [];
for (const step of plan) {
  if (step.action === "drop") continue;
  out.push(`${step.action} ${step.value.sha} ${step.value.subject}`);
}
out.push(""); // trailing newline before the help block
out.push(...trailing);

// Trailing newline keeps git happy and matches POSIX text-file convention.
writeFileSync(todoPath, out.join("\n") + "\n");

outro("Rebase plan written — git will continue.");
