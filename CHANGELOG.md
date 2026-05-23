# Changelog

All notable changes to clickprompt will be documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] — 2026-05-23

🚢 **First stable release.** The API is now frozen under [semver](https://semver.org/) — see the [Stability](./README.md#stability) section in README. From here on, breaking changes will only ship in a 2.0 release with at least one minor release of deprecation notice.

### Added
- **CommonJS build** alongside ESM. Both are published in the same package and Node picks the right one automatically. CJS users can now `require("clickprompt")` without any wrapper.
- **`tests/cjs-smoke.cjs`** — dedicated CJS smoke suite (13 checks). Runs as part of `prepublishOnly` so a broken CJS build can never reach npm.
- **`scripts/fix-dist.mjs`** — writes `type: commonjs` / `type: module` marker files into `dist/cjs` and `dist/esm` so Node disambiguates them under our root `type: module` package.
- **Composite emoji width support** in `visualWidth()`:
  - Zero Width Joiner (U+200D) clusters collapse to a single grapheme width — 👨‍👩‍👧, 👨‍💻, 👩‍❤️‍💋‍👨, 🏳️‍🌈 all measure as 2
  - Regional indicator pairs render as flags of total width 2 — 🇰🇷, 🇺🇸, 🇯🇵 …
  - Skin tone modifiers (U+1F3FB–U+1F3FF) contribute 0 (the base already counted)
  - Variation Selector-16 (U+FE0F) promotes narrow emoji bases to width 2 — ☎️, ❤️, ✈️ now measure correctly while ☎ stays at 1
  - Variation Selector-15 (U+FE0E) keeps text presentation
  - Scattered auto-wide emoji outside the main blocks (⭐, ⬛, ⭕, ⬅) added to the wide range

### Changed
- **`exports` map** now provides `import` + `require` + `types` conditions for each entry point (`.`, `./inquirer`, `./prompts`, `./package.json`).
- **Build pipeline** is now `tsc → tsc -p tsconfig.cjs.json → node scripts/fix-dist.mjs`. Output layout is `dist/esm/` and `dist/cjs/`.
- Test/example imports updated to `dist/esm/...` paths.

### Notes
- Bumped directly from 0.3.1 → 1.0.0. The 0.x line is no longer maintained.
- 14 new emoji width tests, bringing the suite to **106 ESM tests + 13 CJS smoke checks**.

## [0.3.1] — 2026-05-22

### Fixed
- **Wide-character cursor positioning** in `text`, `password`, `number`, and `confirm`. Hangul / CJK / emoji labels and input now render with the cursor in the correct column. Previously the cursor would land too far left because we counted code units instead of visual width.
- **`text()` SIGINT listener leak.** Each prompt registered a `process.once("SIGINT")` handler that was never removed on normal completion. Raw mode already routes Ctrl-C through stdin (`\x03`), so the listener was redundant; it's been removed entirely.
- **`multiselect()` `max` enforcement** now happens at toggle time, not just at submit time. Users can no longer check more boxes than allowed.
- **`reorder()` duplicate-safe index tracking.** When the list contained equal values (e.g. duplicate strings) the drag handler used `Array.indexOf` to find the moved item's new position, which returned the *first* match rather than the actual position. Replaced with `reorderArrayWithIndex` which returns the position directly.
- **`spinner()` exit safety.** If the process died (uncaught exception, signal) while the spinner was running, the terminal would be left with the cursor hidden. Spinner now registers its own exit/uncaughtException handlers that restore the cursor.
- **`confirm()` button hit-test.** Geometry was correct for ASCII labels but broken for wide-character labels (e.g. `yesLabel: "네"`). Rewrote the layout calculation using `visualWidth()`.

### Added
- `MouseBuffer` — stateful mouse parser that handles SGR sequences split across multiple stdin chunks. Important for SSH / slow links where a single press event can be delivered byte-by-byte. Each prompt instance gets its own buffer.
- `reorderArrayWithIndex(arr, from, to, isLocked?)` — like `reorderArray` but also returns the new index of the moved item. Pure function, lock-aware.
- `visualWidth(str)`, `stripAnsi(str)`, `styledWidth(str)` — zero-dependency replacements for `string-width` + `strip-ansi`, exposed via `clickprompt/internal/string-width` (not part of the stable public API, but useful for downstream widgets).
- `examples/korean.js` — Hangul prompt smoke test.
- `process.uncaughtException` + `SIGTERM` cleanup in the shared prompt runtime. No more terminals left stuck in raw mode + mouse on when something throws.
- 37 additional unit tests (now 92 total): wide-character widths, MouseBuffer split sequences, duplicate-safe reorder, API-shape error handling.
- `sideEffects: false` in `package.json` for bundler tree-shaking.
- **Known limitations** section in README — honest about ESM-only, legacy cmd.exe, tmux config, wide-char edge cases, and 0.x semver policy.

## [0.3.0] — 2026-05-22

### Added
- **`reorder()`** — drag-to-reorder prompt. The signature feature of clickprompt:
  click an item and drag it to a new position, the list reflows in real time
  as your cursor moves. Keyboard fallback via `Space` to grab + `↑/↓` to move.
  Items can be `locked: true` to pin them — they cannot be grabbed and they
  block drag-through. Killer use case: replacing `git rebase -i`.
- `reorderArray(arr, from, to, isLocked?)` helper, pure function — exported
  for tests and custom widgets. Honors lock barriers.
- `examples/reorder.js` and `examples/reorder-rebase.js` demos.
- 18 additional unit tests covering drag-sequence parsing, lock-barrier
  movement, and identity preservation.

## [0.2.0] — 2026-05-22

### Added
- `text()`, `password()`, `number()`, `confirm()`, `autocomplete()`, `toggle()`,
  `spinner()` prompts
- `intro()`, `outro()`, `note()`, `log*()` decorations
- `clickprompt/inquirer` — drop-in adapter for `@inquirer/prompts`
- `clickprompt/prompts` — drop-in adapter for `terkelg/prompts`
- `detectTerminal()` — environment detection (TTY, CI, tmux, SSH, legacy cmd.exe)
- Bracketed paste mode protection during prompts
- Graceful cleanup on SIGINT, SIGTERM, and process exit
- `AbortSignal` support for programmatic cancellation
- GitHub Actions CI matrix (Linux / macOS / Windows × Node 18, 20, 22)
- 37 unit tests across mouse, key, detector, and adapter surfaces

## [0.1.0] — 2026-05-22

### Added
- Initial release: `select()` and `multiselect()` prompts with mouse click + wheel scroll
- ANSI SGR mouse mode parsing (`parseMouse`, `parseMouseAll`, `stripMouse`)
- Terminal control utilities (`enableMouse`, `disableMouse`, `queryCursorPosition`, etc.)
- Key normalization (`parseKey`)
- Full TypeScript types
- Zero runtime dependencies
- 20 unit tests for mouse and key parsers

[Unreleased]: https://github.com/leedongg2/clickprompt/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/leedongg2/clickprompt/releases/tag/v0.1.0
