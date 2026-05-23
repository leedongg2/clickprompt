/**
 * Shared lifecycle for every interactive prompt:
 *
 *   1. Detect terminal capabilities
 *   2. Query cursor row → set anchor
 *   3. Pre-compensate for overflow (so mouse y stays consistent)
 *   4. Set raw mode, hide cursor, enable mouse (if supported)
 *   5. Disable bracketed paste (otherwise pasted text injects ESC[200~ noise)
 *   6. Wire SIGINT / SIGTERM / 'exit' to cleanup so we never leave a
 *      terminal stuck in raw mode with mouse on
 *   7. On finish: clear our rendered lines, restore everything
 */

import type { WriteStream } from "node:tty";
import {
  enableMouse,
  disableMouse,
  hideCursor,
  showCursor,
  clearLines,
  queryCursorPosition,
  getTermSize,
} from "../terminal.js";
import { detectTerminal, type TerminalInfo } from "../detector.js";
import { installExitHooks } from "./exit-hooks.js";
import { enableWindowsMouseInput } from "./win-console.js";

// Bracketed paste: when enabled (often by default in modern shells),
// pasted text is wrapped in ESC[200~ ... ESC[201~. We don't want this
// inside prompts because it corrupts our parsing. Save/restore.
const BRACKETED_PASTE_OFF = "\x1b[?2004l";
const BRACKETED_PASTE_ON = "\x1b[?2004h";

export interface PromptRuntimeOpts {
  /** Force mouse on/off, overriding auto-detect. */
  useMouse?: boolean;
  /** AbortSignal for programmatic cancellation. */
  signal?: AbortSignal;
  /** Hide the cursor while the prompt is active. Default true. */
  hideCursor?: boolean;
  /** stdout to write to. Default `process.stdout`. */
  output?: WriteStream;
  /** stdin to read from. Default `process.stdin`. */
  input?: NodeJS.ReadStream;
}

export interface PromptRuntime {
  /** Terminal row of the first rendered line (1-based, absolute). */
  anchorRow: number;
  /** Whether mouse mode is active for this prompt. */
  mouseActive: boolean;
  /** Terminal info snapshot. */
  term: TerminalInfo;
  /** Lines we've rendered (used by clearAndRender). */
  renderedLines: number;
  /** Number of lines reserved at setup time (for overflow precompensation). */
  reservedLines: number;
  /** Clean up everything. Idempotent. */
  cleanup: () => void;
  /**
   * Clear what we've rendered and write new content. Optionally reposition
   * the cursor inside the new frame in the SAME atomic write — pass
   * `{ up, col }` where `up` is the number of lines above the last rendered
   * line (0 = stay on bottom) and `col` is the 1-based column. Passing the
   * cursor here (vs. writing your own `\x1b[NA \x1b[colG` after render)
   * lets the runtime keep track of the offset so the NEXT render's clear
   * loop walks up from the correct row — otherwise it erases rows ABOVE
   * the prompt area.
   */
  render: (
    content: string,
    cursor?: { up: number; col: number },
  ) => void;
  /**
   * Register a callback for terminal resize (SIGWINCH). The callback
   * fires on every resize event until `cleanup()` is called. Typically
   * each prompt registers its own redraw function here.
   */
  onResize: (callback: () => void) => void;
  /**
   * Register a callback to fire when the abort signal triggers.
   * Cleanup happens before the callbacks are called, so the callback
   * should focus on rejecting the prompt's outer Promise. If no signal
   * was passed to setupPrompt, this is a no-op.
   */
  onAbort: (callback: () => void) => void;
  /** stdin we listen on. */
  input: NodeJS.ReadStream;
  /** stdout we write to. */
  output: WriteStream;
}

export class CancelledError extends Error {
  constructor(message = "Prompt cancelled") {
    super(message);
    this.name = "CancelledError";
  }
}

/**
 * Allocate a prompt runtime. Throws if no TTY is available.
 *
 * @param reservedLines Maximum number of lines this prompt will render
 *   at once. Used to pre-allocate vertical space so click coordinates
 *   stay valid even if rendering pushes the terminal to scroll.
 */
export async function setupPrompt(
  reservedLines: number,
  opts: PromptRuntimeOpts = {},
): Promise<PromptRuntime> {
  // Cheap early-out: don't waste time entering raw mode / querying the
  // cursor if the caller already aborted before we got here.
  if (opts.signal?.aborted) {
    throw new CancelledError("Aborted before start");
  }

  const term = detectTerminal();

  const input = opts.input ?? process.stdin;
  const output = opts.output ?? process.stdout;

  // Validate the streams we'll actually use, not the process defaults.
  // A caller can pass custom streams (multiplexed terminals, test
  // harnesses); detectTerminal() only knows about process.stdin/stdout
  // so checking term.isTTY here would refuse legitimate setups.
  const inputIsTTY = (input as { isTTY?: boolean }).isTTY === true;
  const outputIsTTY = (output as { isTTY?: boolean }).isTTY === true;
  if (!inputIsTTY || !outputIsTTY) {
    throw new Error(
      "clickprompt requires an interactive TTY. " +
        "Detected non-TTY environment — likely a pipe, redirect, or CI.",
    );
  }

  const mouseActive = opts.useMouse ?? term.canUseMouse;
  const hideTheCursor = opts.hideCursor ?? true;

  // CRITICAL: raw mode must be ON before querying cursor position.
  // In line-buffered (non-raw) mode the terminal driver swallows the
  // DSR reply until Enter is pressed, so our 200ms timeout always
  // expires and the anchor falls back to a guess — which silently
  // breaks mouse click hit-tests. Order matters here.
  const wasRaw = input.isRaw;
  const wasPaused = input.isPaused();
  const wasEncoding = input.readableEncoding;
  input.setRawMode(true);
  input.resume();
  input.setEncoding("utf8");

  const pos = await queryCursorPosition(200, input, output).catch(() => null);
  const { rows } = getTermSize(output);

  let anchorRow: number;
  if (pos) {
    const overshoot = pos.row + reservedLines - 1 - rows;
    if (overshoot > 0) {
      // Push room. Terminal scrolls and the cursor sits at the bottom
      // row. We need to walk it back UP to where the first prompt line
      // should start, otherwise render() begins at the bottom and every
      // subsequent line scrolls older lines off-screen (visible only
      // when reservedLines is small enough to fit before the bottom).
      output.write("\n".repeat(overshoot));
      output.write(`\x1b[${overshoot}A`);
      anchorRow = pos.row - overshoot;
    } else {
      anchorRow = pos.row;
    }
  } else {
    // Can't query — assume bottom of screen.
    anchorRow = Math.max(1, rows - reservedLines + 1);
  }

  output.write(BRACKETED_PASTE_OFF);
  if (mouseActive) {
    // Windows-only: libuv's raw mode omits ENABLE_MOUSE_INPUT on the
    // console buffer, so classic conhost (powershell.exe blue window)
    // never captures clicks. Patch it via PowerShell pinvoke before
    // turning on the VT mouse modes. No-op on non-Windows and inside
    // Windows Terminal (WT_SESSION); see internal/win-console.ts for
    // the full story.
    enableWindowsMouseInput();
    enableMouse(output);
  }
  if (hideTheCursor) hideCursor(output);

  let cleaned = false;
  const cleanupListeners: Array<() => void> = [];
  const resizeCallbacks: Array<() => void> = [];
  const abortCallbacks: Array<() => void> = [];

  // Tracks how many lines above the bottom of the rendered area the cursor
  // currently sits. text() and autocomplete() reposition the cursor onto
  // the query line so the user can see where they're typing; without this
  // bookkeeping, the next render's clear loop would walk up from the
  // moved-up position and erase rows ABOVE the prompt (verified
  // regression — pre-fix, an error → keystroke cycle drifted the prompt
  // up by one row per redraw and orphaned the error line).
  let cursorLineFromBottom = 0;

  // Stdout emits 'resize' when the terminal is resized. We forward to
  // any callbacks registered via `runtime.onResize`.
  const onResizeEvent = () => {
    if (cleaned) return;
    for (const cb of resizeCallbacks) {
      try {
        cb();
      } catch {
        // Don't let a buggy callback take down the prompt.
      }
    }
  };
  output.on("resize", onResizeEvent);
  cleanupListeners.push(() => output.removeListener("resize", onResizeEvent));

  const runtime: PromptRuntime = {
    anchorRow,
    mouseActive,
    term,
    renderedLines: 0,
    reservedLines,
    input,
    output,
    cleanup: () => {
      if (cleaned) return;
      cleaned = true;

      // If the cursor was repositioned above the bottom of the rendered
      // area (text/autocomplete), step back down first so clearLines walks
      // up from the actual bottom and doesn't erase rows above the prompt.
      if (cursorLineFromBottom > 0) {
        output.write(`\x1b[${cursorLineFromBottom}B`);
        cursorLineFromBottom = 0;
      }

      // Clear what we rendered.
      clearLines(runtime.renderedLines, output);

      // Restore terminal state.
      if (mouseActive) disableMouse(output);
      if (hideTheCursor) showCursor(output);
      output.write(BRACKETED_PASTE_ON);

      input.setRawMode(wasRaw ?? false);
      // Restore the caller's original encoding when there was one. If
      // they had `readableEncoding === null` (Buffer-mode stream), there
      // is no public way to revert — once setEncoding('utf8') is set,
      // both setEncoding(null) and setEncoding(undefined) leave the
      // decoder at utf8 (verified on Node 18-22). The previous code
      // called setEncoding(undefined) believing it dropped back to
      // Buffer mode; it actually doesn't. Skip the call in that case
      // and accept the encoding pollution — better than masking the
      // limitation with a no-op that looked like it did something.
      if (typeof wasEncoding === "string") {
        input.setEncoding(wasEncoding);
      }
      // Decide whether to pause input. Two competing concerns:
      //   1. Don't pause user code's own stdin reader (BUG #29).
      //   2. Don't leave stdin flowing when nobody is reading — the CLI
      //      would refuse to exit because Node keeps the event loop
      //      alive for the active stream (BUG #71).
      // Resolution: pause IFF there are no other 'data' listeners left.
      // Callers must have removed their own listener before invoking
      // cleanup (every prompt does — see BUG #47 fix).
      if (input.listenerCount("data") === 0) {
        input.pause();
      } else if (wasPaused) {
        // There ARE other listeners, but the stream was already paused
        // when we entered. Respect that — re-pause and let them resume
        // explicitly if they want.
        input.pause();
      }

      for (const off of cleanupListeners) {
        try {
          off();
        } catch {
          // A bad listener (e.g. a removed callback hook) shouldn't
          // prevent the rest of cleanup from running. Swallow and continue.
        }
      }
    },
    render: (
      content: string,
      cursor?: { up: number; col: number },
    ) => {
      // Atomic write: emit the clear sequence, new content, AND any cursor
      // reposition as a single stdout write. Two separate writes let the
      // terminal redraw the cleared frame for an instant before the new
      // content arrives, which shows up as flicker during fast updates
      // (mouse drag, spinner frame churn, etc.). One buffer = one paint
      // = no flicker.
      let out = "";
      // Step back to the bottom of the previous render before erasing —
      // the cursor may have been moved up by the previous draw to expose
      // the user's typing position (text/autocomplete).
      if (cursorLineFromBottom > 0) {
        out += `\x1b[${cursorLineFromBottom}B`;
        cursorLineFromBottom = 0;
      }
      for (let i = 0; i < runtime.renderedLines; i++) {
        if (i > 0) out += "\x1b[1A";
        out += "\x1b[2K\r";
      }
      out += content;
      if (cursor) {
        if (cursor.up > 0) out += `\x1b[${cursor.up}A`;
        out += `\x1b[${cursor.col}G`;
        cursorLineFromBottom = cursor.up;
      }
      output.write(out);
      runtime.renderedLines = countLines(content);
    },
    onResize: (callback: () => void) => {
      resizeCallbacks.push(callback);
    },
    onAbort: (callback: () => void) => {
      // If the abort signal fires AFTER setupPrompt returns but BEFORE
      // the calling prompt has finished wiring up its callbacks, we'd
      // otherwise leave the caller awaiting forever. Synchronously run
      // any callback that registers post-cleanup so it can reject.
      if (cleaned) {
        try {
          callback();
        } catch {
          // swallow — abort cleanup is best-effort
        }
        return;
      }
      abortCallbacks.push(callback);
    },
  };

  // Process-level safety net. If the program dies abnormally (uncaught
  // exception, SIGTERM, plain exit) we must restore the terminal first.
  // The helper handles the uncaughtException re-throw correctly so we
  // don't accidentally turn a crash into a zombie.
  const exitHooks = installExitHooks(() => runtime.cleanup());
  cleanupListeners.push(() => exitHooks.detach());

  // Honor abort signal.
  if (opts.signal) {
    if (opts.signal.aborted) {
      runtime.cleanup();
      throw new CancelledError("Aborted before start");
    }
    const onAbort = () => {
      // Run prompt-side callbacks FIRST so each one removes its own
      // `data` listener before cleanup checks `listenerCount`. If we
      // cleanup first, the per-prompt onData is still attached, so
      // listenerCount > 0 means cleanup never pauses stdin — and Node
      // keeps the event loop alive for the still-flowing stream. The
      // caller's `await` resolves with rejection but the process refuses
      // to exit. Same shape as BUG #71, just on the abort path.
      for (const cb of abortCallbacks) {
        try {
          cb();
        } catch {
          // Don't let a buggy callback hide other abort handlers.
        }
      }
      runtime.cleanup();
    };
    opts.signal.addEventListener("abort", onAbort, { once: true });
    cleanupListeners.push(() =>
      opts.signal!.removeEventListener("abort", onAbort),
    );
  }

  return runtime;
}

function countLines(s: string): number {
  if (s.length === 0) return 0;
  let n = 1;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) === 10) n++;
  }
  return n;
}
