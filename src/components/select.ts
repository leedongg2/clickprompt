/**
 * Single-choice select prompt with mouse support.
 *
 *   - ↑/↓ or wheel : move highlight
 *   - Enter or click : confirm
 *   - Esc / Ctrl-C : cancel
 *
 * Uses the shared `setupPrompt()` runtime so we inherit:
 *   - raw-mode-first cursor query (correct anchor)
 *   - bracketed-paste protection
 *   - SIGTERM / uncaughtException / exit cleanup safety net
 *   - mouse mode + cursor restoration on cleanup
 */

import { MouseBuffer } from "../mouse.js";
import { parseKey } from "../keys.js";
import { color, symbols } from "../style.js";
import {
  setupPrompt,
  CancelledError,
  type PromptRuntimeOpts,
} from "../internal/runtime.js";
import {
  clampValid,
  firstEnabled,
  stepIndex,
} from "../internal/list-helpers.js";
import { lazy } from "../internal/lazy-prompt.js";

export interface SelectOption<T = unknown> {
  label: string;
  value: T;
  hint?: string;
  disabled?: boolean;
}

export interface SelectConfig<T = unknown> extends PromptRuntimeOpts {
  message: string;
  options: SelectOption<T>[];
  /** Max visible rows of options at once. Default 10. */
  pageSize?: number;
  /** Initial highlight index. Default 0. */
  initial?: number;
  /** Wrap from last to first when moving. Default true. */
  loop?: boolean;
  /** Disable the mouse hint in the header. Default false. */
  hideHint?: boolean;
}

export { CancelledError } from "../internal/runtime.js";

export function select<T = unknown>(
  config: SelectConfig<T>,
): Promise<T> {
  return lazy(() => selectImpl(config));
}

async function selectImpl<T = unknown>(
  config: SelectConfig<T>,
): Promise<T> {
  const {
    message,
    options,
    pageSize = 10,
    initial = 0,
    loop = true,
    hideHint = false,
  } = config;

  if (options.length === 0) {
    throw new Error("select(): options[] must not be empty");
  }
  if (options.every((o) => o.disabled)) {
    throw new Error(
      "select(): every option is disabled — there's nothing to pick",
    );
  }

  const visibleCount = Math.min(pageSize, options.length);

  let selected = clampValid(options, initial);
  let scrollTop = 0;

  // Reserve: header + visible options + (overflow footer if needed)
  const reserved = 1 + visibleCount + (options.length > visibleCount ? 1 : 0);
  const rt = await setupPrompt(reserved, config);

  // Stateful mouse parser — handles SGR sequences split across chunks.
  const mouseBuf = new MouseBuffer();

  const render = () => {
    // Adjust scroll window so `selected` is visible.
    if (selected < scrollTop) scrollTop = selected;
    if (selected >= scrollTop + visibleCount) {
      scrollTop = selected - visibleCount + 1;
    }

    const lines: string[] = [];
    const hint = hideHint
      ? ""
      : color.dim(" (↑↓ / scroll, click or enter)");
    lines.push(
      `${color.cyan(symbols.question)} ${color.bold(message)}${hint}`,
    );

    const end = Math.min(scrollTop + visibleCount, options.length);
    for (let i = scrollTop; i < end; i++) {
      const opt = options[i]!;
      const isSel = i === selected;
      const marker = isSel ? color.cyan(symbols.pointer) : " ";
      let label = opt.label;
      if (opt.disabled) label = color.dim(label);
      else if (isSel) label = color.cyan(label);
      const hintText = opt.hint ? " " + color.dim(opt.hint) : "";
      lines.push(`${marker} ${label}${hintText}`);
    }

    if (options.length > visibleCount) {
      const above = scrollTop;
      const below = options.length - end;
      const parts: string[] = [];
      if (above > 0) parts.push(`↑${above} more`);
      if (below > 0) parts.push(`↓${below} more`);
      lines.push("  " + color.dim(parts.join(" · ")));
    }

    rt.render(lines.join("\n"));
  };

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (val: T) => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      rt.cleanup();
      const chosen = options[selected]!;
      rt.output.write(
        `${color.green(symbols.check)} ${color.bold(message)} ${color.dim("›")} ${color.cyan(chosen.label)}\n`,
      );
      resolve(val);
    };

    const cancel = () => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      rt.cleanup();
      rt.output.write(
        `${color.red(symbols.cross)} ${color.bold(message)}\n`,
      );
      reject(new CancelledError());
    };

    const moveSel = (delta: number) => {
      const next = stepIndex(options, selected, delta, loop);
      if (next !== selected) {
        selected = next;
        render();
      }
    };

    const onData = (data: Buffer | string) => {
      // Stateful mouse parsing (split-safe).
      const events = mouseBuf.feed(data);
      for (const ev of events) {
        if (ev.button === "wheel-up") {
          moveSel(-1);
        } else if (ev.button === "wheel-down") {
          moveSel(1);
        } else if (ev.button === "left" && ev.pressed && !ev.drag) {
          // Map absolute row → option index. Require !ev.drag so a press
          // that the user then drags across rows commits to the *press*
          // row, not whatever row the cursor was on when released. Without
          // this guard, drag motion events (pressed=true, drag=true) fire
          // additional "clicks" that move selection underneath the user.
          const optY = ev.y - (rt.anchorRow + 1);
          const end = Math.min(scrollTop + visibleCount, options.length);
          if (optY >= 0 && optY < end - scrollTop) {
            const idx = scrollTop + optY;
            const opt = options[idx];
            if (opt && !opt.disabled) {
              if (idx === selected) {
                finish(opt.value);
                return;
              }
              selected = idx;
              render();
            }
          }
        }
      }

      // Anything left after stripping mouse data is key input.
      const keyData = mouseBuf.consumeRemaining();
      if (!keyData) return;
      const k = parseKey(keyData);
      if (!k) return;

      switch (k.key) {
        case "up":
          moveSel(-1);
          break;
        case "down":
          moveSel(1);
          break;
        case "pageup":
          moveSel(-visibleCount);
          break;
        case "pagedown":
          moveSel(visibleCount);
          break;
        case "home":
          selected = firstEnabled(options, 0, 1) ?? selected;
          render();
          break;
        case "end":
          selected = firstEnabled(options, options.length - 1, -1) ?? selected;
          render();
          break;
        case "enter": {
          const opt = options[selected];
          if (opt && !opt.disabled) finish(opt.value);
          break;
        }
        case "esc":
        case "ctrl-c":
        case "ctrl-d":
          cancel();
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
    render();
  });
}
