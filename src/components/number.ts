/**
 * Number input. Built on `text()` with numeric validation and parsing.
 */

import { text } from "./text.js";
import type { PromptRuntimeOpts } from "../internal/runtime.js";
import { lazy } from "../internal/lazy-prompt.js";

export interface NumberConfig extends PromptRuntimeOpts {
  message: string;
  initial?: number;
  min?: number;
  max?: number;
  /** Allow non-integer values. Default true. */
  float?: boolean;
  placeholder?: string;
}

export function number(config: NumberConfig): Promise<number> {
  return lazy(() => numberImpl(config));
}

async function numberImpl(config: NumberConfig): Promise<number> {
  const {
    message,
    initial,
    min = -Infinity,
    max = Infinity,
    float = true,
    placeholder,
  } = config;

  if (max < min) {
    throw new Error(`number(): max=${max} must be >= min=${min}`);
  }

  const raw = await text({
    ...config,
    message,
    initial: initial === undefined ? "" : String(initial),
    placeholder,
    validate: (val) => {
      // Trim first — otherwise `Number("   ")` evaluates to 0 and a
      // whitespace-only entry sneaks through as a "valid" zero.
      const trimmed = val.trim();
      if (trimmed.length === 0) return "Required";
      const num = float ? Number(trimmed) : parseInt(trimmed, 10);
      if (!Number.isFinite(num)) return "Not a number";
      if (!float && !/^-?\d+$/.test(trimmed)) return "Must be an integer";
      if (num < min) return `Must be ≥ ${min}`;
      if (num > max) return `Must be ≤ ${max}`;
      return true;
    },
  });

  return float ? Number(raw.trim()) : parseInt(raw.trim(), 10);
}
