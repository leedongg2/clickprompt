/**
 * Decorations that frame a prompt session — clack-style.
 *
 *   intro("create-app")
 *   await text({ message: "Project name" })
 *   await select({ message: "Framework", options: [...] })
 *   outro("All set! Run `npm install`")
 *
 * All functions accept an optional `WriteStream` so callers can pipe
 * output somewhere other than `process.stdout` (testing, capture, etc.).
 */

import type { WriteStream } from "node:tty";
import { color } from "./style.js";

const BAR = "│";
const BAR_START = "┌";
const BAR_END = "└";

export function intro(
  message: string,
  stream: WriteStream = process.stdout,
): void {
  stream.write(`${color.cyan(BAR_START)}  ${color.bold(message)}\n`);
  stream.write(`${color.cyan(BAR)}\n`);
}

export function outro(
  message: string,
  stream: WriteStream = process.stdout,
): void {
  stream.write(`${color.cyan(BAR)}\n`);
  stream.write(`${color.cyan(BAR_END)}  ${color.bold(message)}\n`);
}

/**
 * Boxed note in the middle of a session.
 *
 *   ◆  Heads up
 *   │  This will overwrite your config file.
 */
export function note(
  message: string,
  title = "Note",
  stream: WriteStream = process.stdout,
): void {
  const lines = message.split("\n");
  stream.write(`${color.cyan("◆")}  ${color.bold(title)}\n`);
  for (const line of lines) {
    stream.write(`${color.cyan(BAR)}  ${line}\n`);
  }
  stream.write(`${color.cyan(BAR)}\n`);
}

/** Convenience messages with matching formatting. */
export function log(
  message: string,
  stream: WriteStream = process.stdout,
): void {
  stream.write(`${color.cyan(BAR)}  ${message}\n`);
}

export function logSuccess(
  message: string,
  stream: WriteStream = process.stdout,
): void {
  stream.write(`${color.green("◆")}  ${message}\n`);
}

export function logWarning(
  message: string,
  stream: WriteStream = process.stdout,
): void {
  stream.write(`${color.yellow("◆")}  ${message}\n`);
}

export function logError(
  message: string,
  stream: WriteStream = process.stdout,
): void {
  stream.write(`${color.red("◆")}  ${message}\n`);
}
