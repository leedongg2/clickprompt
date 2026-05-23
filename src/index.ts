/**
 * clickprompt — mouse-enabled interactive prompts for the terminal.
 *
 * @example
 *   import { select, multiselect, confirm, text, autocomplete } from "clickprompt";
 *
 *   const region = await select({
 *     message: "Pick a region",
 *     options: [
 *       { label: "us-east-1", value: "us-east-1" },
 *       { label: "ap-northeast-2", value: "ap-northeast-2" },
 *     ],
 *   });
 */

// --- prompts ---
export { select } from "./components/select.js";
export type { SelectOption, SelectConfig } from "./components/select.js";

export { multiselect } from "./components/multiselect.js";
export type { MultiSelectConfig } from "./components/multiselect.js";

export { text } from "./components/text.js";
export type { TextConfig, Validator } from "./components/text.js";

export { password } from "./components/password.js";
export type { PasswordConfig } from "./components/password.js";

export { number } from "./components/number.js";
export type { NumberConfig } from "./components/number.js";

export { confirm } from "./components/confirm.js";
export type { ConfirmConfig } from "./components/confirm.js";

export { autocomplete } from "./components/autocomplete.js";
export type { AutocompleteConfig } from "./components/autocomplete.js";

export { toggle } from "./components/toggle.js";
export type { ToggleConfig } from "./components/toggle.js";

export { reorder, reorderArray, reorderArrayWithIndex } from "./components/reorder.js";
export type {
  ReorderOption,
  ReorderConfig,
  ReorderAction,
  ReorderActionResult,
} from "./components/reorder.js";

export { spinner } from "./components/spinner.js";
export type { Spinner } from "./components/spinner.js";

export { form } from "./components/form.js";
export type {
  FormConfig,
  FormStep,
  FormSteps,
  FormResult,
} from "./components/form.js";


// --- decorations (clack-style framing) ---
export {
  intro,
  outro,
  note,
  log,
  logSuccess,
  logWarning,
  logError,
} from "./decorations.js";

// --- errors ---
export { CancelledError } from "./internal/runtime.js";
export type { PromptRuntimeOpts } from "./internal/runtime.js";

// --- terminal detection ---
export { detectTerminal, getMouseHint } from "./detector.js";
export type { TerminalInfo } from "./detector.js";

// --- low-level building blocks for advanced users ---
export {
  parseMouse,
  parseMouseAll,
  stripMouse,
  MouseBuffer,
} from "./mouse.js";
export type { MouseEvent, MouseButton } from "./mouse.js";

export {
  enableMouse,
  disableMouse,
  hideCursor,
  showCursor,
  clearLines,
  queryCursorPosition,
  getTermSize,
} from "./terminal.js";
export type { MouseOpts } from "./terminal.js";

export { parseKey } from "./keys.js";
export type { Key, KeyEvent } from "./keys.js";

// String-width utilities — useful for building custom widgets that
// need to align Hangul / CJK / emoji correctly.
export {
  visualWidth,
  styledWidth,
  stripAnsi,
} from "./internal/string-width.js";
