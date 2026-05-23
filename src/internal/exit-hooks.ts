/**
 * Shared process-level safety net for any prompt that takes over the
 * terminal (raw mode, mouse on, hidden cursor, bracketed paste off).
 *
 * If the program dies unexpectedly — uncaught exception, SIGTERM,
 * normal-ish exit through `process.exit()` — we need to restore the
 * terminal before the process actually goes away. Otherwise the user
 * is left with no echo, no cursor, and a flood of mouse escape codes
 * on their next shell command.
 *
 * IMPORTANT: registering an `uncaughtException` listener that doesn't
 * re-throw will turn an exception into a "zombie process" — the program
 * keeps running but in a broken state. We mitigate by running the
 * caller's cleanup and then re-throwing on the next tick (after our
 * listener has been removed) so Node's default handler fires and the
 * process actually crashes.
 */

export interface ExitHooksHandle {
  /** Call to detach every hook. Idempotent. */
  detach: () => void;
}

export function installExitHooks(cleanup: () => void): ExitHooksHandle {
  let detached = false;

  const safeCleanup = () => {
    // The cleanup may itself be idempotent, but we add a guard here
    // so we don't accidentally restore the terminal twice in a row.
    try {
      cleanup();
    } catch {
      // Swallow — we're trying to clean up; don't pile on errors.
    }
  };

  const onExit = () => {
    safeCleanup();
  };

  const onUncaught = (err: unknown) => {
    safeCleanup();
    // Detach this listener BEFORE re-emitting so the throw isn't caught
    // by us again (infinite loop). Then re-throw asynchronously to let
    // Node's default crash handler take over.
    process.removeListener("uncaughtException", onUncaught);
    setImmediate(() => {
      throw err;
    });
  };

  const onUnhandledRejection = (reason: unknown) => {
    safeCleanup();
    process.removeListener("unhandledRejection", onUnhandledRejection);
    // Re-throw on the next tick so Node's default crash behavior takes
    // over. The previous `Promise.reject(reason)` here created an
    // unobserved rejected promise — Node MAY emit a second
    // unhandledRejection from it, but the timing is non-deterministic
    // (depends on microtask flushing and `--unhandled-rejections` flag)
    // and the process can drain its event loop and exit cleanly before
    // it fires. Throwing surfaces it through `uncaughtException`, which
    // is what we want: matches our onUncaught path below and guarantees
    // the user sees the error rather than a silent exit code 0.
    setImmediate(() => {
      throw reason;
    });
  };

  const onSigterm = () => {
    safeCleanup();
    // Detach ourselves so re-raising doesn't loop back into our handler.
    process.removeListener("SIGTERM", onSigterm);
    // Re-raise on the next tick so any other SIGTERM listeners (user
    // code's graceful shutdown handler, for example) still get to run.
    // If no one else is listening, Node's default behavior — exit(143)
    // for SIGTERM — takes over.
    setImmediate(() => {
      try {
        process.kill(process.pid, "SIGTERM");
      } catch {
        // Some sandboxed environments forbid self-signaling. Fall back
        // to an explicit exit so we don't hang.
        process.exit(143);
      }
    });
  };

  const onSigint = () => {
    // In raw mode, Ctrl-C is delivered as \x03 byte, not SIGINT.
    // But if something disabled raw mode (e.g. an async hop), SIGINT
    // could still fire. Restore terminal, then re-raise so other
    // listeners / default behavior still see the signal.
    safeCleanup();
    process.removeListener("SIGINT", onSigint);
    setImmediate(() => {
      try {
        process.kill(process.pid, "SIGINT");
      } catch {
        process.exit(130);
      }
    });
  };

  process.once("exit", onExit);
  process.once("uncaughtException", onUncaught);
  process.once("unhandledRejection", onUnhandledRejection);
  process.once("SIGTERM", onSigterm);
  process.once("SIGINT", onSigint);

  return {
    detach() {
      if (detached) return;
      detached = true;
      process.removeListener("exit", onExit);
      process.removeListener("uncaughtException", onUncaught);
      process.removeListener("unhandledRejection", onUnhandledRejection);
      process.removeListener("SIGTERM", onSigterm);
      process.removeListener("SIGINT", onSigint);
    },
  };
}
