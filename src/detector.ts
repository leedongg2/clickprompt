/**
 * Terminal environment detection.
 *
 * Used to decide:
 *   - whether to enable mouse mode at all
 *   - whether to render colors
 *   - whether to print a hint about tmux mouse mode
 *
 * Conservative: when in doubt, assume the modern path (mouse on).
 */

import { release as osRelease } from "node:os";

export interface TerminalInfo {
  /** Both stdin and stdout are TTYs. */
  isTTY: boolean;
  /** Running under CI (GitHub Actions, GitLab CI, etc.). */
  isCI: boolean;
  /** Legacy Windows `cmd.exe` — no SGR mouse support. */
  isLegacyWindowsCmd: boolean;
  /** Mouse mode is safe to enable. */
  canUseMouse: boolean;
  /** Inside a tmux session. May need `set -g mouse on`. */
  isTmux: boolean;
  /** Inside a GNU screen session. Mouse support varies. */
  isScreen: boolean;
  /** Connected over SSH. Most modern clients still support mouse. */
  isSSH: boolean;
  /** Terminal program name (best effort). */
  termProgram: string;
}

const CI_VARS = [
  "CI",
  "CONTINUOUS_INTEGRATION",
  "GITHUB_ACTIONS",
  "GITLAB_CI",
  "CIRCLECI",
  "TRAVIS",
  "JENKINS_URL",
  "BUILDKITE",
];

export function detectTerminal(): TerminalInfo {
  const isTTY =
    process.stdin.isTTY === true && process.stdout.isTTY === true;

  const isCI = CI_VARS.some((v) => {
    const val = process.env[v];
    if (val === undefined) return false;
    // Allow explicit opt-out: `CI=false` or `CI=0` shouldn't trigger
    // mouse-off when the user is deliberately overriding the env.
    if (val === "" || val === "0" || val === "false" || val === "False") {
      return false;
    }
    return true;
  });

  // Windows 10+ conhost.exe supports SGR mouse (1006) natively, so bare
  // cmd.exe works fine — the env-var fence we used to rely on was too
  // conservative and disabled mouse for the majority of Windows users
  // who never set WT_SESSION / ConEmuANSI / MSYSTEM. Node 18+ requires
  // Win10+, but check the version anyway so future regressions on
  // pre-Win10 hosts (manual Node builds) still degrade gracefully.
  const isWindows = process.platform === "win32";
  const winMajor = isWindows
    ? parseInt(osRelease().split(".")[0] ?? "0", 10)
    : 0;
  const isLegacyWindowsCmd = isWindows && winMajor > 0 && winMajor < 10;

  const isTmux = Boolean(process.env.TMUX);
  const isScreen = process.env.TERM?.startsWith("screen") === true && !isTmux;
  const isSSH = Boolean(
    process.env.SSH_CLIENT || process.env.SSH_TTY || process.env.SSH_CONNECTION,
  );

  const termProgram =
    process.env.TERM_PROGRAM || process.env.TERM || "unknown";

  return {
    isTTY,
    isCI,
    isLegacyWindowsCmd,
    canUseMouse: isTTY && !isCI && !isLegacyWindowsCmd,
    isTmux,
    isScreen,
    isSSH,
    termProgram,
  };
}

/**
 * Human-readable hint shown once at the top of a prompt if we detect
 * a known mouse-gotcha environment. Returns null when there's nothing
 * useful to say.
 */
export function getMouseHint(info: TerminalInfo): string | null {
  if (!info.canUseMouse) return null;
  if (info.isTmux) {
    return "tmux: add `set -g mouse on` to ~/.tmux.conf for clicks";
  }
  if (info.isScreen) {
    return "GNU screen: mouse may need `mousetrack on` in ~/.screenrc";
  }
  return null;
}
