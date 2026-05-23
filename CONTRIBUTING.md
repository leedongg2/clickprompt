# Contributing to clickprompt

Thanks for your interest! This project values small, surgical changes.

## Setup

```bash
git clone https://github.com/leedongg2/clickprompt.git
cd clickprompt
npm install
npm run build
npm test
```

## Project layout

```
src/
├── components/      # individual prompts
├── adapters/        # inquirer + prompts compatibility shims
├── internal/        # shared runtime (setup/cleanup/anchor)
├── mouse.ts         # SGR mouse parser
├── keys.ts          # key normalization
├── terminal.ts      # ANSI control sequences
├── detector.ts      # environment detection
├── style.ts         # ANSI colors + symbols
├── decorations.ts   # intro/outro/note/log
└── index.ts         # public exports
tests/               # node:test unit tests
examples/            # runnable examples (manual QA)
```

## Design principles

1. **Zero dependencies.** Don't add any. The ~28 KB package size is a feature.
2. **Mouse is additive.** Every prompt must work fully with keyboard only.
3. **Terminal safety.** A prompt must always restore raw mode, cursor visibility, mouse mode, and bracketed paste mode — even on SIGINT, SIGTERM, or process exit.
4. **TypeScript strict.** All code passes `tsc --strict`. No `any` in public types.
5. **Tiny PRs.** Smaller PRs review faster and ship faster.

## Adding a new prompt

1. Create `src/components/<name>.ts`. Use `setupPrompt()` from `internal/runtime.ts`.
2. Export it from `src/index.ts`.
3. Add a runnable example in `examples/<name>.js`.
4. Add unit tests for any parsing/utility logic in `tests/<name>.test.js`.
5. Update `CHANGELOG.md` under `[Unreleased]`.

## Manual QA checklist (before publishing)

Run each example in:
- macOS Terminal.app
- iTerm2
- VS Code integrated terminal
- Windows Terminal
- tmux (with `set -g mouse on`)
- An SSH session

Verify:
- ✅ Mouse click selects
- ✅ Wheel scrolls
- ✅ Keyboard still works
- ✅ Ctrl-C restores terminal cleanly (no stuck raw mode / hidden cursor / mouse on)

## Releasing

Maintainers only:

```bash
npm version <patch|minor|major>
git push --follow-tags
npm publish --access public
```
