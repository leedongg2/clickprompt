/**
 * Yes/No confirmation prompt. Renders two clickable buttons:
 *
 *   ? Continue? › [ Yes ]  [ No ]
 *
 * Mouse: click either button to choose.
 * Keys: ←/→ or y/n/tab to toggle, Enter to confirm.
 *
 * Wide-character aware (Hangul / CJK / emoji in labels render correctly).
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

export interface ConfirmConfig extends PromptRuntimeOpts {
  message: string;
  /** Default highlighted button. Default true (Yes). */
  initial?: boolean;
  yesLabel?: string;
  noLabel?: string;
}

export function confirm(config: ConfirmConfig): Promise<boolean> {
  return lazy(() => confirmImpl(config));
}

async function confirmImpl(config: ConfirmConfig): Promise<boolean> {
  const {
    message,
    initial = true,
    yesLabel = "Yes",
    noLabel = "No",
  } = config;

  const rt = await setupPrompt(1, config);
  const mouseBuf = new MouseBuffer();
  let value = initial;

  // Layout geometry (1-based columns).
  //   header  [ Yes ]  [ No ]
  //
  // Visible width of each button = "[ " + label + " ]" = label width + 4.
  const header = `${color.cyan(symbols.question)} ${color.bold(message)} ${color.dim("›")} `;
  const headerCols = styledWidth(header);
  const gap = 2; // spaces between buttons
  const yesBtnWidth = visualWidth(yesLabel) + 4; // "[ " + label + " ]"
  const noBtnWidth = visualWidth(noLabel) + 4;

  const yesStart = headerCols + 1;
  const yesEnd = headerCols + yesBtnWidth;
  const noStart = yesEnd + gap + 1;
  const noEnd = noStart + noBtnWidth - 1;

  const draw = () => {
    const yesText = `[ ${yesLabel} ]`;
    const noText = `[ ${noLabel} ]`;
    const yesBtn = value
      ? color.bold(color.cyan(yesText))
      : color.dim(yesText);
    const noBtn = !value
      ? color.bold(color.cyan(noText))
      : color.dim(noText);
    rt.render(`${header}${yesBtn}${" ".repeat(gap)}${noBtn}`);
  };

  return new Promise<boolean>((resolve, reject) => {
    let settled = false;
    const finish = (v: boolean) => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      rt.cleanup();
      rt.output.write(
        `${color.green(symbols.check)} ${color.bold(message)} ${color.dim("›")} ${color.cyan(v ? yesLabel : noLabel)}\n`,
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
      // Stateful mouse parsing — split-safe AND preserves non-mouse bytes.
      const events = mouseBuf.feed(raw);
      for (const ev of events) {
        if (
          ev.button === "left" &&
          ev.pressed &&
          !ev.drag &&
          ev.y === rt.anchorRow
        ) {
          if (ev.x >= yesStart && ev.x <= yesEnd) {
            finish(true);
            return;
          }
          if (ev.x >= noStart && ev.x <= noEnd) {
            finish(false);
            return;
          }
        }
      }

      // Anything not consumed by mouse parsing is key input.
      const keyData = mouseBuf.consumeRemaining();
      if (!keyData) return;
      const k = parseKey(keyData);
      if (!k) return;

      switch (k.key) {
        case "left":
          // UI is `[ Yes ]  [ No ]`. Left arrow = move highlight to Yes.
          if (!value) {
            value = true;
            draw();
          }
          break;
        case "right":
          // Right arrow = move highlight to No.
          if (value) {
            value = false;
            draw();
          }
          break;
        case "tab":
        case "shift-tab":
          value = !value;
          draw();
          break;
        case "y":
          finish(true);
          break;
        case "n":
          finish(false);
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
