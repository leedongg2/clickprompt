/**
 * Low-level terminal control: mouse tracking modes, cursor visibility,
 * cursor position queries, line clearing.
 *
 * All sequences are standard ANSI / DEC private mode (DECSET / DECRST).
 */

import type { WriteStream } from "node:tty";

// --- Mouse tracking modes ---
// 1000 : X10/normal mouse tracking (press + release)
// 1002 : button-event tracking (also reports drag motion)
// 1003 : any-event tracking (also reports hover motion) — heavy, off by default
// 1006 : SGR extended coordinates (REQUIRED for x/y > 223)

const MOUSE_ON = "\x1b[?1000h\x1b[?1002h\x1b[?1006h";
const MOUSE_ON_WITH_HOVER = "\x1b[?1000h\x1b[?1003h\x1b[?1006h";
const MOUSE_OFF = "\x1b[?1006l\x1b[?1003l\x1b[?1002l\x1b[?1000l";

const CURSOR_HIDE = "\x1b[?25l";
const CURSOR_SHOW = "\x1b[?25h";

const ALT_SCREEN_ENTER = "\x1b[?1049h";
const ALT_SCREEN_EXIT = "\x1b[?1049l";

export interface MouseOpts {
  /** Track hover (mouse-move without button). Heavier — only enable if you need it. */
  hover?: boolean;
}

export function enableMouse(
  stream: WriteStream = process.stdout,
  opts: MouseOpts = {},
): void {
  stream.write(opts.hover ? MOUSE_ON_WITH_HOVER : MOUSE_ON);
}

export function disableMouse(stream: WriteStream = process.stdout): void {
  stream.write(MOUSE_OFF);
}

export function hideCursor(stream: WriteStream = process.stdout): void {
  stream.write(CURSOR_HIDE);
}

export function showCursor(stream: WriteStream = process.stdout): void {
  stream.write(CURSOR_SHOW);
}

export function enterAltScreen(stream: WriteStream = process.stdout): void {
  stream.write(ALT_SCREEN_ENTER);
}

export function exitAltScreen(stream: WriteStream = process.stdout): void {
  stream.write(ALT_SCREEN_EXIT);
}

/**
 * Clear `n` lines upward starting from the current cursor row.
 * Cursor ends at the start of the first cleared line.
 */
export function clearLines(
  n: number,
  stream: WriteStream = process.stdout,
): void {
  if (n <= 0) return;
  let out = "";
  for (let i = 0; i < n; i++) {
    if (i > 0) out += "\x1b[1A"; // move up one line
    out += "\x1b[2K\r"; // erase entire line, return to column 1
  }
  stream.write(out);
}

export function moveCursorTo(
  col: number,
  row: number,
  stream: WriteStream = process.stdout,
): void {
  stream.write(`\x1b[${row};${col}H`);
}

/**
 * Query the terminal for the current cursor position.
 *
 * Sends DSR (Device Status Report) `ESC[6n` and listens for the reply
 * `ESC[<row>;<col>R`. The reply arrives on stdin, so this temporarily
 * attaches a listener and removes it once the reply is captured (or
 * the timeout fires).
 *
 * Note: stdin must be in raw mode for this to work — line-buffered
 * mode swallows the DSR reply until the user hits Enter.
 */
export function queryCursorPosition(
  timeoutMs = 200,
  stdin: NodeJS.ReadStream = process.stdin,
  stdout: WriteStream = process.stdout,
): Promise<{ row: number; col: number } | null> {
  return new Promise((resolve) => {
    if (!stdin.isTTY) {
      resolve(null);
      return;
    }

    let buf = "";
    let done = false;

    const onData = (chunk: Buffer | string) => {
      const s = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      buf += s;
      const m = buf.match(/\x1b\[(\d+);(\d+)R/);
      if (m && !done) {
        done = true;
        cleanup();
        resolve({ row: parseInt(m[1]!, 10), col: parseInt(m[2]!, 10) });
      }
    };

    const cleanup = () => {
      stdin.removeListener("data", onData);
      clearTimeout(timer);
    };

    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      resolve(null);
    }, timeoutMs);

    stdin.on("data", onData);
    stdout.write("\x1b[6n");
  });
}

/**
 * Read raw terminal size. Falls back gracefully for non-TTY streams
 * (e.g. piped output during testing). Accepts a custom stream so
 * callers using a non-default output (multiplexed terminals, test
 * harnesses) get measurements for *that* stream.
 */
export function getTermSize(
  stream: WriteStream = process.stdout,
): { cols: number; rows: number } {
  return {
    cols: stream.columns ?? 80,
    rows: stream.rows ?? 24,
  };
}
