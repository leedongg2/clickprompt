#!/usr/bin/env node
/**
 * mouse-doctor — interactive diagnostic for "why isn't my mouse working?"
 *
 * Run with:    node scripts/mouse-doctor.mjs
 *
 * Reports what we detected about the terminal, attempts to enable mouse
 * mode, and prints every SGR mouse event we receive. Click / scroll a
 * few times to see if events come through. Press q or Ctrl-C to quit.
 *
 * If you see events: clickprompt mouse support works in your terminal.
 * If you don't: the terminal is consuming events upstream (QuickEdit
 * mode in conhost, a mouse-grabbing parent like tmux, an SSH client
 * that strips them, etc.) — fix it there.
 */

import { detectTerminal } from "../dist/esm/detector.js";
import { enableMouse, disableMouse } from "../dist/esm/terminal.js";
import { MouseBuffer } from "../dist/esm/mouse.js";
import { enableWindowsMouseInput } from "../dist/esm/internal/win-console.js";

const info = detectTerminal();
console.log("--- terminal detection ---");
console.log(JSON.stringify(info, null, 2));
console.log("WT_SESSION =", process.env.WT_SESSION ?? "(unset)");
console.log("stdin.isTTY =", process.stdin.isTTY);
console.log("stdout.isTTY =", process.stdout.isTTY);

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error("\nNot a TTY — can't test mouse. Run this directly from a terminal.");
  process.exit(1);
}

process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.setEncoding("utf8");

if (process.platform === "win32") {
  const t0 = Date.now();
  const ok = enableWindowsMouseInput();
  console.log(
    `\nWindows ENABLE_MOUSE_INPUT pinvoke: ${ok ? "OK" : "FAILED"} (${Date.now() - t0}ms)`,
  );
  if (!ok) {
    console.log(
      "  → PowerShell pinvoke didn't succeed. On classic conhost (the blue\n" +
        "    PowerShell window), clicks won't be captured. Try Windows Terminal,\n" +
        "    or disable QuickEdit Mode: right-click title bar → Properties →\n" +
        "    Options → uncheck 'QuickEdit Mode'.",
    );
  }
}

enableMouse(process.stdout);
console.log("\n--- mouse events ---");
console.log("Click anywhere and scroll. Press 'q' or Ctrl-C to quit.\n");

const buf = new MouseBuffer();
process.stdin.on("data", (data) => {
  const events = buf.feed(data);
  for (const ev of events) {
    console.log(
      `  ${ev.button.padEnd(11)} x=${String(ev.x).padStart(3)} y=${String(ev.y).padStart(3)}` +
        `  pressed=${ev.pressed} drag=${ev.drag}` +
        (ev.shift ? " +shift" : "") +
        (ev.ctrl ? " +ctrl" : "") +
        (ev.alt ? " +alt" : ""),
    );
  }
  const leftover = buf.consumeRemaining();
  if (leftover === "q" || leftover === "\x03") quit(0);
});

function quit(code) {
  disableMouse(process.stdout);
  process.stdin.setRawMode(false);
  process.stdin.pause();
  console.log("\n(done)");
  process.exit(code);
}

process.on("SIGINT", () => quit(0));
