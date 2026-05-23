/**
 * Normalize raw stdin bytes (raw mode) into named keys.
 * Only the keys we actually care about for prompts — keeping this tiny.
 */

export type Key =
  | "up"
  | "down"
  | "left"
  | "right"
  | "enter"
  | "space"
  | "tab"
  | "shift-tab"
  | "esc"
  | "backspace"
  | "ctrl-c"
  | "ctrl-d"
  | "ctrl-a"
  | "ctrl-e"
  | "ctrl-u"
  | "ctrl-w"
  | "ctrl-k"
  | "home"
  | "end"
  | "pageup"
  | "pagedown"
  | "delete"
  | "a"
  | "n"
  | "y"
  | "char";

export interface KeyEvent {
  key: Key;
  /** Raw character if `key === "char"`, otherwise the matched sequence. */
  char: string;
}

export function parseKey(data: string): KeyEvent | null {
  if (!data || data.length === 0) return null;

  // ---- Multi-byte escape sequences ----
  // Standard CSI variants
  if (data === "\x1b[A") return { key: "up", char: data };
  if (data === "\x1b[B") return { key: "down", char: data };
  if (data === "\x1b[C") return { key: "right", char: data };
  if (data === "\x1b[D") return { key: "left", char: data };
  if (data === "\x1b[H" || data === "\x1b[1~" || data === "\x1b[7~")
    return { key: "home", char: data };
  if (data === "\x1b[F" || data === "\x1b[4~" || data === "\x1b[8~")
    return { key: "end", char: data };
  if (data === "\x1b[5~") return { key: "pageup", char: data };
  if (data === "\x1b[6~") return { key: "pagedown", char: data };
  if (data === "\x1b[Z") return { key: "shift-tab", char: data };
  if (data === "\x1b[3~") return { key: "delete", char: data };

  // Application/SS3 mode (xterm DECCKM = ON) — some terminals send these
  // for arrow / home / end depending on user settings or curses apps that
  // ran before our process. Treat them identically to the CSI versions.
  if (data === "\x1bOA") return { key: "up", char: data };
  if (data === "\x1bOB") return { key: "down", char: data };
  if (data === "\x1bOC") return { key: "right", char: data };
  if (data === "\x1bOD") return { key: "left", char: data };
  if (data === "\x1bOH") return { key: "home", char: data };
  if (data === "\x1bOF") return { key: "end", char: data };

  // ---- Single byte control chars ----
  if (data === "\r" || data === "\n") return { key: "enter", char: data };
  if (data === "\t") return { key: "tab", char: data };
  if (data === " ") return { key: "space", char: data };
  if (data === "\x1b") return { key: "esc", char: data };
  if (data === "\x03") return { key: "ctrl-c", char: data };
  if (data === "\x04") return { key: "ctrl-d", char: data };
  if (data === "\x7f" || data === "\b") return { key: "backspace", char: data };

  // Text-editing shortcuts (readline-style). Most shells bind these and
  // users expect them in interactive prompts too.
  if (data === "\x01") return { key: "ctrl-a", char: data }; // Home (line)
  if (data === "\x05") return { key: "ctrl-e", char: data }; // End (line)
  if (data === "\x15") return { key: "ctrl-u", char: data }; // Clear line back
  if (data === "\x17") return { key: "ctrl-w", char: data }; // Delete word back
  if (data === "\x0b") return { key: "ctrl-k", char: data }; // Clear line forward

  // These are *also* CSI-shaped on their own, but more commonly come as
  // literal single chars when typed directly.
  if (data === "a" || data === "A") return { key: "a", char: data };
  if (data === "n" || data === "N") return { key: "n", char: data };
  if (data === "y" || data === "Y") return { key: "y", char: data };

  // ---- Single visible char ----
  if (data.length === 1 && data.charCodeAt(0) >= 0x20) {
    return { key: "char", char: data };
  }

  return null;
}
