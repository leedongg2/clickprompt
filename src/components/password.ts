/**
 * Password input. Just a thin wrapper around `text()` with masking.
 */

import { text } from "./text.js";
import type { Validator } from "./text.js";
import type { PromptRuntimeOpts } from "../internal/runtime.js";

export interface PasswordConfig extends PromptRuntimeOpts {
  message: string;
  initial?: string;
  /** Defaults to "•". Pass "" for completely hidden input. */
  mask?: string;
  validate?: Validator;
}

export function password(config: PasswordConfig): Promise<string> {
  return text({
    ...config,
    mask: config.mask ?? "•",
  });
}
