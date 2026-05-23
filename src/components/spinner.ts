/**
 * Spinner for long-running tasks. Clack-style API: start / message / stop.
 *
 *   const s = spinner();
 *   s.start("Building…");
 *   ... do work
 *   s.stop("Built ✔");
 *
 * Process-exit safe: if the program dies (uncaught exception, signal,
 * etc.) while the spinner is active, we restore the cursor and clear
 * the spinner line so the user's terminal isn't left in a weird state.
 */

import { hideCursor, showCursor, clearLines } from "../terminal.js";
import { color } from "../style.js";

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const INTERVAL_MS = 80;

export interface Spinner {
  start: (message?: string) => void;
  message: (message: string) => void;
  stop: (finalMessage?: string, success?: boolean) => void;
  isActive: () => boolean;
}

export function spinner(): Spinner {
  let timer: NodeJS.Timeout | null = null;
  let frameIdx = 0;
  let currentMsg = "";
  let active = false;
  const out = process.stdout;
  let exitHandler: (() => void) | null = null;
  let uncaughtHandler: ((err: unknown) => void) | null = null;
  let sigintHandler: (() => void) | null = null;

  // Collapse newlines (and bare CRs) into spaces. The render path only
  // clears one row per tick — a multi-line message would leave stale
  // lines from the previous frame visible. Better to silently flatten
  // than to corrupt the user's terminal.
  const sanitize = (s: string): string => s.replace(/\r\n|\r|\n/g, " ");

  const tick = () => {
    if (!active) return;
    clearLines(1, out);
    out.write(`${color.cyan(FRAMES[frameIdx]!)} ${currentMsg}`);
  };

  /**
   * Idempotent cleanup of spinner artifacts. Used by both `stop()` and
   * by our signal handlers. Does NOT call `process.exit` — that's left
   * to other handlers / default behavior, so we play nice with user
   * code that registers its own SIGINT listeners.
   */
  const safeCleanup = () => {
    if (!active) return;
    active = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    clearLines(1, out);
    showCursor(out);
  };

  const detach = () => {
    if (exitHandler) {
      process.removeListener("exit", exitHandler);
      exitHandler = null;
    }
    if (uncaughtHandler) {
      process.removeListener("uncaughtException", uncaughtHandler);
      uncaughtHandler = null;
    }
    if (sigintHandler) {
      process.removeListener("SIGINT", sigintHandler);
      sigintHandler = null;
    }
  };

  return {
    start(message = "") {
      if (active) return;
      active = true;
      currentMsg = sanitize(message);
      frameIdx = 0;
      hideCursor(out);
      out.write(`${color.cyan(FRAMES[0]!)} ${currentMsg}`);
      timer = setInterval(() => {
        frameIdx = (frameIdx + 1) % FRAMES.length;
        tick();
      }, INTERVAL_MS);
      timer.unref?.();

      // Restore cursor on a normal exit.
      exitHandler = () => safeCleanup();
      process.once("exit", exitHandler);

      // Uncaught exception: clean up AND re-throw so the process actually
      // crashes the way it would have without us. Registering a listener
      // without re-throwing turns an exception into a zombie — the bug we
      // fixed in the prompt runtime, applied here too.
      uncaughtHandler = (err: unknown) => {
        safeCleanup();
        process.removeListener("uncaughtException", uncaughtHandler!);
        uncaughtHandler = null;
        setImmediate(() => {
          throw err;
        });
      };
      process.once("uncaughtException", uncaughtHandler);

      // SIGINT: cleanup, detach ourselves, then re-raise so the SIGNAL
      // actually has effect. Comment used to claim "no other SIGINT
      // listener → Node default exit still runs" — that's not how Node
      // works. The moment we attach a SIGINT listener the default exit
      // is suppressed, so a vanilla `spinner.start(); await neverResolves()`
      // would silently absorb Ctrl-C and refuse to die. Detaching + re-
      // raising restores the user's expected behavior (and lets a real
      // user-registered SIGINT handler run too).
      sigintHandler = () => {
        safeCleanup();
        if (sigintHandler) {
          process.removeListener("SIGINT", sigintHandler);
          sigintHandler = null;
        }
        setImmediate(() => {
          try {
            process.kill(process.pid, "SIGINT");
          } catch {
            process.exit(130);
          }
        });
      };
      process.once("SIGINT", sigintHandler);
    },

    message(message: string) {
      currentMsg = sanitize(message);
      if (active) tick();
    },

    stop(finalMessage = "", success = true) {
      if (!active) {
        // Already stopped (or never started) — make sure handlers are
        // detached if they were attached.
        detach();
        return;
      }
      active = false;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      clearLines(1, out);
      if (finalMessage) {
        const icon = success ? color.green("✔") : color.red("✖");
        out.write(`${icon} ${finalMessage}\n`);
      }
      showCursor(out);
      detach();
    },

    isActive() {
      return active;
    },
  };
}
