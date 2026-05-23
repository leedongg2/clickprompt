/**
 * Boolean toggle prompt — a simpler, more visual alternative to confirm().
 *
 *   ? Notifications  ◯ off  ●  on
 *
 * Mouse: click anywhere on a state to choose it.
 * Keys: ←/→/space to flip, Enter to confirm.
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
import { lazy } from "../internal/lazy-prompt.js";

export interface ToggleConfig extends PromptRuntimeOpts {
  message: string;
  initial?: boolean;
  onLabel?: string;
  offLabel?: string;
}

export function toggle(config: ToggleConfig): Promise<boolean> {
  return lazy(() => toggleImpl(config));
}

async function toggleImpl(config: ToggleConfig): Promise<boolean> {
  const {
    message,
    initial = false,
    onLabel = "on",
    offLabel = "off",
  } = config;

  const rt = await setupPrompt(1, config);
  let value = initial;

  const header = `${color.cyan(symbols.question)} ${color.bold(message)} ${color.dim("›")} `;
  const headerCols = styledWidth(header);

  const draw = () => {
    const off = !value
      ? color.cyan(`${symbols.bullet} ${offLabel}`)
      : color.dim(`${symbols.circle} ${offLabel}`);
    const on = value
      ? color.cyan(`${symbols.bullet} ${onLabel}`)
      : color.dim(`${symbols.circle} ${onLabel}`);
    rt.render(`${header}${off}   ${on}`);
  };

  // Geometry for click hit-testing — use visual width so Hangul / CJK
  // / emoji labels (e.g. onLabel: "켜기") get correct hit boxes.
  // Each visible button is: bullet (width 1) + space (1) + label width.
  const offTextWidth = 1 + 1 + visualWidth(offLabel);
  const onTextWidth = 1 + 1 + visualWidth(onLabel);
  const offStart = headerCols + 1;
  const offEnd = headerCols + offTextWidth;
  const onStart = offEnd + 3 + 1;
  const onEnd = onStart + onTextWidth - 1;

  return new Promise<boolean>((resolve, reject) => {
    let settled = false;
    const mouseBuf = new MouseBuffer();

    const finish = (v: boolean) => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      rt.cleanup();
      rt.output.write(
        `${color.green(symbols.check)} ${color.bold(message)} ${color.dim("›")} ${color.cyan(v ? onLabel : offLabel)}\n`,
      );
      resolve(v);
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
      const events = mouseBuf.feed(raw);
      for (const ev of events) {
        if (
          ev.button === "left" &&
          ev.pressed &&
          !ev.drag &&
          ev.y === rt.anchorRow
        ) {
          if (ev.x >= offStart && ev.x <= offEnd) {
            value = false;
            draw();
            return;
          }
          if (ev.x >= onStart && ev.x <= onEnd) {
            value = true;
            draw();
            return;
          }
        }
      }

      const keyData = mouseBuf.consumeRemaining();
      if (!keyData) return;
      const k = parseKey(keyData);
      if (!k) return;

      switch (k.key) {
        case "left":
          // UI is `off  on`. Left arrow = highlight off.
          if (value) {
            value = false;
            draw();
          }
          break;
        case "right":
          if (!value) {
            value = true;
            draw();
          }
          break;
        case "tab":
        case "shift-tab":
        case "space":
          value = !value;
          draw();
          break;
        case "y":
          value = true;
          draw();
          break;
        case "n":
          value = false;
          draw();
          break;
        case "enter":
          finish(value);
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
    draw();
  });
}
