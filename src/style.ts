/**
 * Minimal ANSI styling. We deliberately avoid pulling in chalk/picocolors
 * to keep `dependencies: []` in package.json — that's a marketing feature.
 *
 * Color-off decision (most-specific wins):
 *   1. NO_COLOR set (any value)         → off  (https://no-color.org)
 *   2. FORCE_COLOR=0 (or "false")       → off
 *   3. FORCE_COLOR=1/2/3/true           → on, even on a pipe
 *   4. otherwise stdout-is-TTY          → on
 *   5. otherwise (pipes, redirects)     → off
 */

function detectNoColor(): boolean {
  if (process.env.NO_COLOR !== undefined) return true;
  const fc = process.env.FORCE_COLOR;
  if (fc !== undefined) {
    // Explicit off
    if (fc === "0" || fc === "false") return true;
    // Explicit on
    return false;
  }
  // Default: off when stdout is piped/redirected.
  return !process.stdout.isTTY;
}

const noColor = detectNoColor();

function wrap(open: number, close: number) {
  return (s: string): string =>
    noColor ? s : `\x1b[${open}m${s}\x1b[${close}m`;
}

export const color = {
  bold: wrap(1, 22),
  dim: wrap(2, 22),
  // SGR 9 / 29 — supported in most modern terminals (iTerm, Kitty,
  // Alacritty, Windows Terminal). Falls back to plain text on the
  // few that don't render it, which is acceptable degradation.
  strike: wrap(9, 29),
  red: wrap(31, 39),
  green: wrap(32, 39),
  yellow: wrap(33, 39),
  blue: wrap(34, 39),
  magenta: wrap(35, 39),
  cyan: wrap(36, 39),
  gray: wrap(90, 39),
};

export type ColorName =
  | "red"
  | "green"
  | "yellow"
  | "blue"
  | "magenta"
  | "cyan"
  | "gray";

// Symbols chosen to render correctly in most modern terminals.
// Windows cmd (legacy) may show "?" — that's acceptable degradation.
export const symbols = {
  question: "?",
  pointer: "❯",
  check: "✔",
  cross: "✖",
  bullet: "●",
  circle: "○",
  checkboxOn: "◉",
  checkboxOff: "◯",
};
