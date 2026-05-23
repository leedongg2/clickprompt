/**
 * Text input prompt.
 *
 * Supports basic line editing (cursor left/right, home/end, backspace,
 * forward-delete). No mouse interaction; this prompt exists primarily
 * for API parity with `prompts` / `inquirer` and as the foundation for
 * `password()` and `number()`.
 *
 * Wide-character aware: the cursor position is calculated using visual
 * width, so Hangul/CJK/emoji labels render correctly.
 */

import { parseKey } from "../keys.js";
import { stripMouse } from "../mouse.js";
import { color, symbols } from "../style.js";
import {
  setupPrompt,
  CancelledError,
  type PromptRuntimeOpts,
} from "../internal/runtime.js";
import { styledWidth, visualWidth } from "../internal/string-width.js";
import { lazy } from "../internal/lazy-prompt.js";

export type Validator = (
  value: string,
) =>
  | string
  | true
  | null
  | undefined
  | Promise<string | true | null | undefined>;

export interface TextConfig extends PromptRuntimeOpts {
  message: string;
  /** Default value shown as faint placeholder and used on empty Enter. */
  initial?: string;
  /** Placeholder shown when empty (no value submitted on Enter). */
  placeholder?: string;
  /** Return string to show as error, or `true` to accept. */
  validate?: Validator;
  /** Mask input as this character (used by `password`). */
  mask?: string;
}

export function text(config: TextConfig): Promise<string> {
  return lazy(() => textImpl(config));
}

async function textImpl(config: TextConfig): Promise<string> {
  const {
    message,
    initial = "",
    placeholder,
    validate,
    mask,
  } = config;

  // Reserve 2 lines: input + (possible) error message.
  // Force mouse OFF — text input doesn't use the mouse and leaving SGR
  // mouse mode on would prevent the terminal's native text-selection
  // (drag to highlight, double-click to copy a word, etc.).
  const rt = await setupPrompt(2, {
    ...config,
    hideCursor: false,
    useMouse: false,
  });

  let value = initial;
  let cursor = value.length;
  let error: string | null = null;

  // `masked` is true whenever the caller asked for any masking at all,
  // including `mask: ""` ("completely hidden"). The previous truthy
  // ternary on `mask` collapsed empty-string to "no mask" and leaked
  // the raw password to the screen — exposed via password({ mask: "" }),
  // prompts({ type: "invisible" }), and inquirer.password({ mask: false }).
  const masked = mask !== undefined;
  const draw = () => {
    const display = masked ? mask!.repeat(value.length) : value;
    const showPlaceholder = value.length === 0 && placeholder;
    const body = showPlaceholder ? color.dim(placeholder) : display;

    const header = `${color.cyan(symbols.question)} ${color.bold(message)} ${color.dim("›")} `;
    const line1 = header + body;
    const line2 = error ? "  " + color.red(error) : "";

    // Position the cursor after the visible portion of the input.
    // For masked input, each char in `value` maps to one mask char (width 1).
    // For plain text, use visual width to support Hangul / CJK / emoji.
    const headerWidth = styledWidth(header);
    const beforeCursor = masked
      ? mask!.repeat(cursor)
      : value.slice(0, cursor);
    const cursorWidth = visualWidth(beforeCursor);
    const cursorCol = headerWidth + cursorWidth + 1;

    // Render + cursor reposition in a single atomic write. Passing the
    // cursor through render() lets the runtime track the offset so the
    // NEXT render's clear loop walks up from the correct row instead of
    // erasing the line above the prompt.
    rt.render(line2 ? line1 + "\n" + line2 : line1, {
      up: line2 ? 1 : 0,
      col: cursorCol,
    });
  };

  return new Promise<string>((resolve, reject) => {
    let validating = false;
    // Set to `true` once the Promise has been resolved/rejected. Without
    // this guard, a cancel/abort issued during an async validate would
    // still let the validator's `.then` run finish()'s cleanup + write
    // path, leaving stale "✔ message" output after the cancel marker.
    let settled = false;

    const finish = async (val: string) => {
      if (settled || validating) return;
      if (validate) {
        validating = true;
        try {
          const maybe = validate(val);
          const result =
            maybe && typeof maybe === "object" && "then" in maybe
              ? await maybe
              : maybe;
          // Re-check after the await — `cancel`/`abort` may have fired
          // while we were waiting on the validator.
          if (settled) return;
          if (result !== true && result != null) {
            error = typeof result === "string" ? result : "Invalid value";
            validating = false;
            draw();
            return;
          }
        } catch (err) {
          if (settled) return;
          error = err instanceof Error ? err.message : "Validation error";
          validating = false;
          draw();
          return;
        }
        validating = false;
      }
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      rt.cleanup();
      const echo = masked ? mask!.repeat(val.length) : val;
      rt.output.write(
        `${color.green(symbols.check)} ${color.bold(message)} ${color.dim("›")} ${color.cyan(echo)}\n`,
      );
      resolve(val);
    };

    const cancel = () => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      rt.cleanup();
      rt.output.write(`${color.red(symbols.cross)} ${color.bold(message)}\n`);
      reject(new CancelledError());
    };

    const onData = (raw: Buffer | string) => {
      // Strip any inadvertent mouse-mode bytes (we're not using mouse
      // here, but if the global mouse-on state leaked from a previous
      // prompt, ignore those bytes rather than treat them as input).
      const data = stripMouse(
        typeof raw === "string" ? raw : raw.toString("utf8"),
      );
      if (!data) return;

      const k = parseKey(data);

      // If parseKey didn't match a known key but the data looks like
      // plain text (printable ASCII / multi-byte UTF-8, no leading ESC),
      // treat it as a paste and insert all printable codepoints. Without
      // this, fast-paste of e.g. an email address or password gets dropped
      // because raw-mode delivers the whole paste as one stdin chunk.
      if (!k) {
        // Same guards as the keyed branch below: don't mutate `value`
        // after the prompt has settled, and don't mutate it while we're
        // awaiting an async validator (the validator would otherwise
        // succeed on a value the user can no longer see).
        if (settled || validating) return;
        if (data.length > 1 && !data.startsWith("\x1b")) {
          // Filter out control chars while preserving multi-byte characters.
          let inserted = "";
          for (const ch of data) {
            const code = ch.codePointAt(0)!;
            if (code >= 0x20 && code !== 0x7f) inserted += ch;
          }
          if (inserted) {
            value = value.slice(0, cursor) + inserted + value.slice(cursor);
            // Cursor is a UTF-16 code-unit index (matches value.slice),
            // so we add inserted.length — NOT the codepoint count, which
            // would land cursor inside a surrogate pair after emoji paste.
            cursor += inserted.length;
            error = null;
            draw();
          }
        }
        return;
      }

      // If an async validate is in flight, ignore everything except
      // cancel keys. This prevents the input buffer from drifting out
      // of sync with what the user saw when they pressed Enter.
      if (validating) {
        if (k.key === "ctrl-c" || k.key === "esc") cancel();
        return;
      }

      // ---- Helpers for surrogate-pair-safe cursor movement ----
      // JS strings are UTF-16. Emoji and other supplementary-plane code
      // points occupy two code units (surrogate pair). To keep cursor
      // and value consistent we step over whole code points, not halves.
      const stepBack = (from: number): number => {
        if (from <= 0) return 0;
        const code = value.charCodeAt(from - 1);
        if (code >= 0xdc00 && code <= 0xdfff && from >= 2) return from - 2;
        return from - 1;
      };
      const stepForward = (from: number): number => {
        if (from >= value.length) return value.length;
        const code = value.charCodeAt(from);
        if (code >= 0xd800 && code <= 0xdbff && from + 1 < value.length)
          return from + 2;
        return from + 1;
      };

      switch (k.key) {
        case "enter":
          finish(value.length ? value : initial);
          return;
        case "esc":
        case "ctrl-c":
          cancel();
          return;
        case "backspace": {
          if (cursor === 0) return;
          const newCursor = stepBack(cursor);
          value = value.slice(0, newCursor) + value.slice(cursor);
          cursor = newCursor;
          error = null;
          draw();
          return;
        }
        case "delete": {
          if (cursor >= value.length) return;
          const end = stepForward(cursor);
          value = value.slice(0, cursor) + value.slice(end);
          error = null;
          draw();
          return;
        }
        case "ctrl-d":
          if (value.length === 0) {
            cancel();
            return;
          }
          if (cursor < value.length) {
            const end = stepForward(cursor);
            value = value.slice(0, cursor) + value.slice(end);
            error = null;
            draw();
          }
          return;
        case "ctrl-u":
          if (cursor > 0) {
            value = value.slice(cursor);
            cursor = 0;
            error = null;
            draw();
          }
          return;
        case "ctrl-k":
          if (cursor < value.length) {
            value = value.slice(0, cursor);
            error = null;
            draw();
          }
          return;
        case "ctrl-w": {
          if (cursor === 0) return;
          let i = cursor;
          while (i > 0 && /\s/.test(value.charAt(i - 1))) i = stepBack(i);
          while (i > 0 && !/\s/.test(value.charAt(i - 1))) i = stepBack(i);
          value = value.slice(0, i) + value.slice(cursor);
          cursor = i;
          error = null;
          draw();
          return;
        }
        case "left":
          if (cursor > 0) {
            cursor = stepBack(cursor);
            draw();
          }
          return;
        case "right":
          if (cursor < value.length) {
            cursor = stepForward(cursor);
            draw();
          }
          return;
        case "home":
        case "ctrl-a":
          cursor = 0;
          draw();
          return;
        case "end":
        case "ctrl-e":
          cursor = value.length;
          draw();
          return;
        case "char":
        case "a":
        case "y":
        case "n":
          value =
            value.slice(0, cursor) + k.char + value.slice(cursor);
          cursor += k.char.length;
          error = null;
          draw();
          return;
        case "space":
          value =
            value.slice(0, cursor) + " " + value.slice(cursor);
          cursor++;
          error = null;
          draw();
          return;
      }
    };

    rt.onAbort(() => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      reject(new CancelledError("Aborted"));
    });

    rt.input.on("data", onData);
    draw();
  });
}
