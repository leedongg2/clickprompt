/**
 * Windows-only console-mode workaround for the classic conhost.exe
 * (the blue PowerShell window that opens from `Win+R → powershell`).
 *
 * THE PROBLEM
 *
 *   libuv's `uv_tty_set_mode(handle, UV_TTY_MODE_RAW)` — the syscall
 *   behind `process.stdin.setRawMode(true)` — sets the console input
 *   mode to:
 *
 *     ENABLE_WINDOW_INPUT | ENABLE_EXTENDED_FLAGS | ENABLE_VIRTUAL_TERMINAL_INPUT
 *
 *   Notably absent: ENABLE_MOUSE_INPUT (0x0010). Without that flag,
 *   conhost never captures mouse events for the process AT ALL. So
 *   even when we DECSET 1000/1002/1006, conhost has nothing to
 *   translate into VT mouse sequences and stdin stays silent on click.
 *
 *   In Windows Terminal (wt.exe) this doesn't matter — ConPTY routes
 *   mouse through VT independently of the legacy console flags — which
 *   is why the same Node program shows mouse working in `wt` and
 *   silently broken in `powershell.exe`. Same code, same OS, different
 *   terminal host.
 *
 * THE FIX
 *
 *   After raw mode is on, additively OR `ENABLE_MOUSE_INPUT` into the
 *   current mode (so we don't clobber the flags libuv just set). We
 *   can't call Win32 SetConsoleMode from Node directly without a native
 *   addon, so we shell out to `powershell.exe` and use Add-Type +
 *   P/Invoke. Slow on first call (~300-800ms cold PowerShell start +
 *   ~200-500ms Add-Type csc compile), but it's one-time per process
 *   and only needed on Windows.
 *
 *   Subsequent prompts in the same process skip the call: console-mode
 *   state lives on the console buffer, not the Node process, so once
 *   we've flipped it once it stays flipped for the whole session.
 *
 *   We save the original mode and restore it on process exit so the
 *   user's shell isn't left with mouse-input on after we're done.
 *
 * NO-OP CASES
 *
 *   - Non-Windows platforms (early return).
 *   - PowerShell.exe missing or sandbox-blocked: swallow the failure
 *     silently. Mouse just won't work in that environment — same
 *     fallback we had before this fix.
 *   - WT_SESSION set: Windows Terminal already routes mouse correctly,
 *     so we skip the PowerShell spawn to keep startup snappy. Other
 *     ConPTY-based hosts (VS Code's terminal, modern Cursor, etc.) get
 *     the fix applied as a precaution — it's idempotent and harmless
 *     where unnecessary.
 */

import { execFileSync } from "node:child_process";

const STD_INPUT_HANDLE = -10;
const ENABLE_MOUSE_INPUT = 0x0010;
const ENABLE_EXTENDED_FLAGS = 0x0080;

let savedMode: number | null = null;
let attempted = false;
let exitHookRegistered = false;

/**
 * Build the inline PowerShell script. Kept short to minimize parse
 * time; uses `Write-Output` to surface the captured original mode so
 * the Node side can read it back and remember it for restore.
 */
function buildEnableScript(): string {
  return [
    "$ErrorActionPreference='Stop'",
    "$s=@'",
    "[DllImport(\"kernel32.dll\",SetLastError=true)] public static extern bool GetConsoleMode(IntPtr h,out uint m);",
    "[DllImport(\"kernel32.dll\",SetLastError=true)] public static extern bool SetConsoleMode(IntPtr h,uint m);",
    "[DllImport(\"kernel32.dll\",SetLastError=true)] public static extern IntPtr GetStdHandle(int n);",
    "'@",
    "$k=Add-Type -MemberDefinition $s -Name CM -Namespace ClickPrompt -PassThru",
    `$h=$k::GetStdHandle(${STD_INPUT_HANDLE})`,
    "$cur=0",
    // GetConsoleMode returns false when the handle isn't a console
    // buffer — happens when stdin is a pipe (CI, `< input.txt`, a
    // parent process redirected us). Print nothing in that case so
    // the Node side falls back to "couldn't enable" cleanly instead
    // of saving a garbage mode of 0 and clobbering on restore.
    "if(-not $k::GetConsoleMode($h,[ref]$cur)){exit 1}",
    // EXTENDED_FLAGS must be set whenever you also want MOUSE_INPUT
    // (and to ensure QuickEdit setting takes effect). Set both. Don't
    // touch any of the other bits libuv configured.
    `$new=$cur -bor ${ENABLE_MOUSE_INPUT} -bor ${ENABLE_EXTENDED_FLAGS}`,
    "if(-not $k::SetConsoleMode($h,$new)){exit 2}",
    "Write-Output $cur",
  ].join("\n");
}

function buildRestoreScript(mode: number): string {
  return [
    "$ErrorActionPreference='SilentlyContinue'",
    "$s=@'",
    "[DllImport(\"kernel32.dll\")] public static extern bool SetConsoleMode(IntPtr h,uint m);",
    "[DllImport(\"kernel32.dll\")] public static extern IntPtr GetStdHandle(int n);",
    "'@",
    "$k=Add-Type -MemberDefinition $s -Name CMR -Namespace ClickPrompt -PassThru",
    `$h=$k::GetStdHandle(${STD_INPUT_HANDLE})`,
    `[void]$k::SetConsoleMode($h,${mode})`,
  ].join("\n");
}

function runPowerShell(script: string, captureOutput: boolean): string | null {
  try {
    // PowerShell's `-EncodedCommand` takes a UTF-16-LE base64 string.
    // We use it instead of `-Command -` (stdin) because reading the
    // script from stdin is unreliable across host configurations
    // (works in a real PS console, silently produces no output when
    // Node feeds the pipe from a redirected/non-console parent).
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    const result = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-NoLogo",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        encoded,
      ],
      {
        // Add-Type cold-compile can be slow on first call; keep the
        // budget generous so we don't time out a working terminal.
        timeout: 8000,
        windowsHide: true,
        stdio: captureOutput
          ? ["ignore", "pipe", "ignore"]
          : ["ignore", "ignore", "ignore"],
      },
    );
    return captureOutput ? result.toString().trim() : "";
  } catch {
    return null;
  }
}

/**
 * Enable ENABLE_MOUSE_INPUT on the console attached to this process.
 * Returns true if the mode was successfully changed (or was already
 * changed earlier in this session), false otherwise.
 *
 * Idempotent: safe to call before every prompt. The expensive
 * PowerShell spawn only happens on the first call.
 */
export function enableWindowsMouseInput(): boolean {
  if (process.platform !== "win32") return false;
  // Windows Terminal routes mouse through ConPTY independent of the
  // legacy console flags, so the pinvoke isn't needed there. Skipping
  // it saves the ~500ms PowerShell cold-start cost in the common case.
  if (process.env.WT_SESSION) return true;
  if (attempted) return savedMode !== null;
  attempted = true;

  const out = runPowerShell(buildEnableScript(), true);
  if (out === null) return false;
  // PowerShell may surface non-fatal warnings (Add-Type's "compiler
  // generated warning", deprecation notices, locale-specific banners
  // on some hosts) ahead of our Write-Output line. Pull the LAST
  // non-empty line — that's where `Write-Output $cur` lands — so the
  // parse doesn't fail on a warning line printed first.
  const lastLine = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop();
  if (!lastLine) return false;
  const parsed = parseInt(lastLine, 10);
  if (!Number.isFinite(parsed)) return false;
  savedMode = parsed;

  // Restore on process exit so the user's terminal isn't left with
  // mouse-input on after our process dies. 'exit' is sync-only, but
  // execFileSync is also sync, so this is fine.
  if (!exitHookRegistered) {
    exitHookRegistered = true;
    process.once("exit", () => {
      restoreWindowsMouseInput();
    });
  }
  return true;
}

/**
 * Restore the console mode captured by `enableWindowsMouseInput`.
 * No-op if enable was never called or already restored. Safe to call
 * from process-exit hooks (synchronous).
 */
export function restoreWindowsMouseInput(): void {
  if (process.platform !== "win32") return;
  if (savedMode === null) return;
  const mode = savedMode;
  savedMode = null;
  runPowerShell(buildRestoreScript(mode), false);
}
