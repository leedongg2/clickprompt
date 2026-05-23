/**
 * Autocomplete prompt — type to filter, click or arrow + enter to select.
 *
 * This is the prompt where mouse support actually changes ergonomics:
 * you don't have to commit to an arrow-key dance after typing a query.
 */

import { parseKey } from "../keys.js";
import { MouseBuffer } from "../mouse.js";
import { color, symbols } from "../style.js";
import {
  setupPrompt,
  CancelledError,
  type PromptRuntimeOpts,
} from "../internal/runtime.js";
import { styledWidth, visualWidth } from "../internal/string-width.js";
import type { SelectOption } from "./select.js";
import { lazy } from "../internal/lazy-prompt.js";

export interface AutocompleteConfig<T = unknown> extends PromptRuntimeOpts {
  message: string;
  options: SelectOption<T>[];
  pageSize?: number;
  initial?: number;
  placeholder?: string;
  /**
   * Custom filter. Default does case-insensitive substring match on label.
   * Return a *score* (higher = better) or null/false/0 to exclude.
   */
  filter?: (query: string, option: SelectOption<T>) => number | null | false;
}

export function autocomplete<T = unknown>(
  config: AutocompleteConfig<T>,
): Promise<T> {
  return lazy(() => autocompleteImpl(config));
}

async function autocompleteImpl<T = unknown>(
  config: AutocompleteConfig<T>,
): Promise<T> {
  const {
    message,
    options,
    pageSize = 8,
    initial = 0,
    placeholder = "type to search…",
    filter = defaultFilter,
  } = config;

  if (options.length === 0) {
    throw new Error("autocomplete(): options[] must not be empty");
  }

  let query = "";
  let selected = initial;
  let scrollTop = 0;

  const visibleCount = Math.min(pageSize, options.length);
  // Reserve: header + visible options + footer
  const rt = await setupPrompt(2 + visibleCount, {
    ...config,
    hideCursor: false,
  });

  type Filtered = { opt: SelectOption<T>; idx: number; score: number };
  let filtered: Filtered[] = options.map((opt, idx) => ({
    opt,
    idx,
    score: 1,
  }));

  const refilter = () => {
    if (query.length === 0) {
      filtered = options.map((opt, idx) => ({ opt, idx, score: 1 }));
    } else {
      filtered = options
        .map((opt, idx) => {
          // Treat a thrown filter as "no match" rather than letting the
          // exception kill the prompt. A user-supplied filter is easy
          // to break (regex compile error on the live query, a typo'd
          // property access on `opt`, etc.) and an uncaught throw here
          // turns into an unhandled stdin-data error — the awaited
          // Promise never resolves and the terminal is left in raw
          // mode with mouse on.
          let score: number | null | false;
          try {
            score = filter(query, opt);
          } catch {
            return null;
          }
          if (!score) return null;
          return { opt, idx, score: typeof score === "number" ? score : 1 };
        })
        .filter((x): x is Filtered => x !== null)
        .sort((a, b) => b.score - a.score);
    }
    selected = Math.min(selected, Math.max(0, filtered.length - 1));
    scrollTop = 0;
  };

  const draw = () => {
    if (selected < scrollTop) scrollTop = selected;
    if (selected >= scrollTop + visibleCount) {
      scrollTop = selected - visibleCount + 1;
    }

    const lines: string[] = [];
    const headerPrefix = `${color.cyan(symbols.question)} ${color.bold(message)} ${color.dim("›")} `;
    const queryDisplay = query.length === 0
      ? color.dim(placeholder)
      : query;
    lines.push(headerPrefix + queryDisplay);

    if (filtered.length === 0) {
      lines.push("  " + color.dim("no matches"));
    } else {
      const end = Math.min(scrollTop + visibleCount, filtered.length);
      for (let i = scrollTop; i < end; i++) {
        const { opt } = filtered[i]!;
        const isSel = i === selected;
        const marker = isSel ? color.cyan(symbols.pointer) : " ";
        const label = isSel ? color.cyan(opt.label) : opt.label;
        const hint = opt.hint ? " " + color.dim(opt.hint) : "";
        lines.push(`${marker} ${label}${hint}`);
      }
      // Pad to visibleCount for consistent layout
      const padding = visibleCount - (end - scrollTop);
      for (let i = 0; i < padding; i++) lines.push("");
    }

    // Position cursor after query — use visual width for Hangul/CJK/emoji.
    const headerWidth = styledWidth(headerPrefix);
    const cursorCol = headerWidth + visualWidth(query) + 1;
    const linesBelow = lines.length - 1;
    // Render + cursor reposition in one atomic write. Passing the cursor
    // through render() lets the runtime track the offset so the next
    // render's clear loop walks up from the bottom row, not from the
    // header — without this the prompt drifted up the screen on every
    // keystroke after the first.
    rt.render(lines.join("\n"), {
      up: linesBelow,
      col: cursorCol,
    });
  };

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const mouseBuf = new MouseBuffer();

    const finish = (val: T, label: string) => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      rt.cleanup();
      rt.output.write(
        `${color.green(symbols.check)} ${color.bold(message)} ${color.dim("›")} ${color.cyan(label)}\n`,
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

    const move = (delta: number) => {
      if (filtered.length === 0) return;
      // Skip disabled options when moving. We bound the search by
      // filtered.length to guarantee termination even if every visible
      // entry happens to be disabled.
      let next = selected;
      const dir = delta > 0 ? 1 : -1;
      let steps = Math.abs(delta);
      let guard = filtered.length;
      while (steps > 0 && guard-- > 0) {
        next += dir;
        if (next < 0) next = filtered.length - 1;
        if (next >= filtered.length) next = 0;
        if (!filtered[next]!.opt.disabled) {
          steps--;
        }
      }
      if (next === selected) return;
      selected = next;
      draw();
    };

    const onData = (raw: Buffer | string) => {
      // Stateful mouse parsing — split-safe AND preserves key bytes.
      const events = mouseBuf.feed(raw);
      for (const ev of events) {
        if (ev.button === "wheel-up") {
          move(-1);
        } else if (ev.button === "wheel-down") {
          move(1);
        } else if (ev.button === "left" && ev.pressed && !ev.drag) {
          // Require !ev.drag so the selection commits to the row the
          // user pressed on, not whatever row they happened to drag the
          // cursor to before release. Drag events arrive as
          // pressed=true with drag=true; treating them as additional
          // clicks made highlight slide under the cursor.
          const optY = ev.y - (rt.anchorRow + 1);
          const end = Math.min(scrollTop + visibleCount, filtered.length);
          if (optY >= 0 && optY < end - scrollTop) {
            const idx = scrollTop + optY;
            const item = filtered[idx];
            // Skip disabled — matches the keyboard "move" behavior
            // and our select.ts / multiselect.ts contract.
            if (item && !item.opt.disabled) {
              if (idx === selected) {
                finish(item.opt.value, item.opt.label);
                return;
              }
              selected = idx;
              draw();
            }
          }
        }
      }

      const keyData = mouseBuf.consumeRemaining();
      if (!keyData) return;
      const k = parseKey(keyData);

      // Paste handling: if parseKey didn't match a known key and the
      // chunk looks like plain printable text, append every printable
      // codepoint to the query at once. Without this, fast pasting drops
      // the entire input because parseKey only matches single-char chunks.
      if (!k) {
        if (keyData.length > 1 && !keyData.startsWith("\x1b")) {
          let inserted = "";
          for (const ch of keyData) {
            const code = ch.codePointAt(0)!;
            if (code >= 0x20 && code !== 0x7f) inserted += ch;
          }
          if (inserted) {
            query += inserted;
            refilter();
            draw();
          }
        }
        return;
      }

      switch (k.key) {
        case "up":
          move(-1);
          break;
        case "down":
          move(1);
          break;
        case "enter": {
          const item = filtered[selected];
          if (item && !item.opt.disabled) {
            finish(item.opt.value, item.opt.label);
          }
          break;
        }
        case "esc":
        case "ctrl-c":
          cancel();
          break;
        case "backspace": {
          if (query.length === 0) break;
          // Step back over a surrogate pair if the last codeunit is a
          // low surrogate — otherwise an emoji-trailing query gets cut
          // in half, leaving a broken string.
          const last = query.charCodeAt(query.length - 1);
          const delLen =
            last >= 0xdc00 && last <= 0xdfff && query.length >= 2 ? 2 : 1;
          query = query.slice(0, query.length - delLen);
          refilter();
          draw();
          break;
        }
        case "ctrl-u":
          // Clear the whole query — common readline binding.
          if (query.length > 0) {
            query = "";
            refilter();
            draw();
          }
          break;
        case "ctrl-w": {
          // Delete last word + any trailing whitespace.
          if (query.length === 0) break;
          let i = query.length;
          while (i > 0 && /\s/.test(query.charAt(i - 1))) i--;
          while (i > 0 && !/\s/.test(query.charAt(i - 1))) i--;
          query = query.slice(0, i);
          refilter();
          draw();
          break;
        }
        case "char":
        case "space":
        case "a":
        case "y":
        case "n":
          query += k.char;
          refilter();
          draw();
          break;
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

function defaultFilter<T>(query: string, opt: SelectOption<T>): number {
  const q = query.toLowerCase();
  const label = opt.label.toLowerCase();
  if (label === q) return 1000;
  if (label.startsWith(q)) return 500;
  if (label.includes(q)) return 100;
  // Fuzzy: all chars of q appear in order in label
  let li = 0;
  for (const c of q) {
    const i = label.indexOf(c, li);
    if (i === -1) return 0;
    li = i + 1;
  }
  return 10;
}
