/**
 * Multi-choice select with mouse support.
 *
 *   - ↑/↓ or wheel : move highlight
 *   - Space or click : toggle selection
 *   - Enter : confirm
 *   - "a" : toggle all
 *   - Esc / Ctrl-C : cancel
 *
 * Uses the shared `setupPrompt()` runtime: raw-mode-first cursor query,
 * bracketed-paste protection, signal-safe cleanup, MouseBuffer for
 * split-safe SGR parsing.
 */

import { MouseBuffer } from "../mouse.js";
import { parseKey } from "../keys.js";
import { color, symbols } from "../style.js";
import {
  setupPrompt,
  CancelledError,
  type PromptRuntimeOpts,
} from "../internal/runtime.js";
import type { SelectOption } from "./select.js";
import { clampValid, stepIndex } from "../internal/list-helpers.js";
import { lazy } from "../internal/lazy-prompt.js";

export interface MultiSelectConfig<T = unknown> extends PromptRuntimeOpts {
  message: string;
  options: SelectOption<T>[];
  pageSize?: number;
  initial?: number;
  loop?: boolean;
  /** Pre-selected values. Each must `===` an option's value. */
  defaultSelected?: T[];
  /** Require at least N selections. Default 0. */
  min?: number;
  /** Allow at most N selections. Default Infinity. */
  max?: number;
  hideHint?: boolean;
}

export function multiselect<T = unknown>(
  config: MultiSelectConfig<T>,
): Promise<T[]> {
  return lazy(() => multiselectImpl(config));
}

async function multiselectImpl<T = unknown>(
  config: MultiSelectConfig<T>,
): Promise<T[]> {
  const {
    message,
    options,
    pageSize = 10,
    initial = 0,
    loop = true,
    defaultSelected = [],
    min = 0,
    max = Infinity,
    hideHint = false,
  } = config;

  if (options.length === 0) {
    throw new Error("multiselect(): options[] must not be empty");
  }
  if (options.every((o) => o.disabled)) {
    throw new Error(
      "multiselect(): every option is disabled — there's nothing to pick",
    );
  }
  // Guard impossible {min, max} ranges. Without these the user would
  // be stuck unable to submit — and unable to debug why.
  if (min < 0) {
    throw new Error(`multiselect(): min=${min} must be >= 0`);
  }
  if (max < min) {
    throw new Error(`multiselect(): max=${max} must be >= min=${min}`);
  }
  const enabledCount = options.filter((o) => !o.disabled).length;
  if (min > enabledCount) {
    throw new Error(
      `multiselect(): min=${min} exceeds enabled options (${enabledCount})`,
    );
  }

  const visibleCount = Math.min(pageSize, options.length);

  let selected = clampValid(options, initial);
  let scrollTop = 0;
  const checked = new Set<number>();
  for (let i = 0; i < options.length; i++) {
    if (defaultSelected.includes(options[i]!.value)) checked.add(i);
  }

  // Reserve: header + options + overflow + error
  const reserved =
    1 + visibleCount + (options.length > visibleCount ? 1 : 0) + 1;
  const rt = await setupPrompt(reserved, config);
  const mouseBuf = new MouseBuffer();

  let errorMsg: string | null = null;

  const render = () => {
    if (selected < scrollTop) scrollTop = selected;
    if (selected >= scrollTop + visibleCount) {
      scrollTop = selected - visibleCount + 1;
    }

    const lines: string[] = [];
    const hint = hideHint
      ? ""
      : color.dim(" (space/click toggle, a=all, enter to confirm)");
    const count = color.dim(`[${checked.size} selected]`);
    lines.push(
      `${color.cyan(symbols.question)} ${color.bold(message)} ${count}${hint}`,
    );

    const end = Math.min(scrollTop + visibleCount, options.length);
    for (let i = scrollTop; i < end; i++) {
      const opt = options[i]!;
      const isSel = i === selected;
      const isOn = checked.has(i);
      const marker = isSel ? color.cyan(symbols.pointer) : " ";
      const box = isOn
        ? color.green(symbols.checkboxOn)
        : color.dim(symbols.checkboxOff);
      let label = opt.label;
      if (opt.disabled) label = color.dim(label);
      else if (isSel) label = color.cyan(label);
      const hintText = opt.hint ? " " + color.dim(opt.hint) : "";
      lines.push(`${marker} ${box} ${label}${hintText}`);
    }

    if (options.length > visibleCount) {
      const above = scrollTop;
      const below = options.length - end;
      const parts: string[] = [];
      if (above > 0) parts.push(`↑${above} more`);
      if (below > 0) parts.push(`↓${below} more`);
      lines.push("  " + color.dim(parts.join(" · ")));
    }

    if (errorMsg) {
      lines.push("  " + color.red(errorMsg));
    }

    rt.render(lines.join("\n"));
  };

  return new Promise<T[]>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      if (checked.size < min) {
        errorMsg = `Select at least ${min}`;
        render();
        return;
      }
      if (checked.size > max) {
        errorMsg = `Select at most ${max}`;
        render();
        return;
      }
      // Only commit `settled` once validation has passed — otherwise a
      // failed Enter would lock the prompt forever (every subsequent
      // Enter would early-return because settled === true).
      settled = true;
      const values: T[] = [];
      for (let i = 0; i < options.length; i++) {
        if (checked.has(i)) values.push(options[i]!.value);
      }
      rt.input.removeListener("data", onData);
      rt.cleanup();
      const labels = values
        .map((v) => options.find((o) => o.value === v)?.label ?? String(v))
        .join(", ");
      rt.output.write(
        `${color.green(symbols.check)} ${color.bold(message)} ${color.dim("›")} ${color.cyan(labels || "(none)")}\n`,
      );
      resolve(values);
    };

    const cancel = () => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      rt.cleanup();
      rt.output.write(`${color.red(symbols.cross)} ${color.bold(message)}\n`);
      reject(new CancelledError());
    };

    const toggle = (i: number) => {
      const opt = options[i];
      if (!opt || opt.disabled) return;
      if (checked.has(i)) {
        checked.delete(i);
        errorMsg = null;
      } else {
        if (checked.size >= max) {
          errorMsg = `At most ${max} can be selected`;
          return;
        }
        checked.add(i);
        errorMsg = null;
      }
    };

    const moveSel = (delta: number) => {
      const next = stepIndex(options, selected, delta, loop);
      if (next !== selected) {
        selected = next;
        render();
      }
    };

    const onData = (data: Buffer | string) => {
      const events = mouseBuf.feed(data);
      for (const ev of events) {
        if (ev.button === "wheel-up") {
          moveSel(-1);
        } else if (ev.button === "wheel-down") {
          moveSel(1);
        } else if (ev.button === "left" && ev.pressed && !ev.drag) {
          // Require !ev.drag so a press that drags across rows toggles
          // only the row that was pressed, not every row the drag
          // crosses. Without this, holding the button and moving the
          // cursor toggles multiple checkboxes per gesture.
          const optY = ev.y - (rt.anchorRow + 1);
          const end = Math.min(scrollTop + visibleCount, options.length);
          if (optY >= 0 && optY < end - scrollTop) {
            const idx = scrollTop + optY;
            const opt = options[idx];
            // Skip clicks on disabled options — matches select.ts.
            // Otherwise highlight visibly jumps to a row that can never
            // be selected, which is confusing UX.
            if (opt && !opt.disabled) {
              selected = idx;
              toggle(idx);
              render();
            }
          }
        }
      }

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
        case "space":
          toggle(selected);
          render();
          break;
        case "a": {
          // Toggle semantic: if anything is checked, clear everything;
          // otherwise select as many as `max` allows. Without this, a
          // user hitting 'a' under `max < enabled.length` got stuck —
          // the first press maxed out selections and subsequent presses
          // did nothing (allOn was unreachable).
          const enabled = options
            .map((o, i) => ({ o, i }))
            .filter((x) => !x.o.disabled);
          const anyOn = enabled.some((x) => checked.has(x.i));
          if (anyOn) {
            for (const x of enabled) checked.delete(x.i);
            errorMsg = null;
          } else {
            for (const x of enabled) {
              if (checked.size >= max) break;
              checked.add(x.i);
            }
            errorMsg =
              max < enabled.length
                ? `Selected first ${max} (max)`
                : null;
          }
          render();
          break;
        }
        case "enter":
          finish();
          break;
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
