/**
 * form() — sequential multi-step wizard.
 *
 *   const result = await form({
 *     name: text({ message: "Project name" }),
 *     framework: select({ message: "Framework", options: [...] }),
 *     features: multiselect({ message: "Features", options: [...] }),
 *     order: reorder({ message: "Pipeline order", options: [...] }),
 *   });
 *
 * Each step runs one after the other. Because every prompt function
 * returns a LazyPrompt (deferred start), four prompts inside one
 * `form({...})` literal don't all race for stdin at construction time
 * — they start, in order, exactly when this function awaits each one.
 *
 * Dynamic steps: pass a function instead of a prompt value to read
 * the accumulated answers from previous steps:
 *
 *   const result = await form({
 *     name: text({ message: "Name" }),
 *     greet: ({ name }) => confirm({ message: `Hi ${name} — proceed?` }),
 *   });
 *
 * Cancel: if any step throws `CancelledError`, the whole form rejects
 * with that error. Partial answers are NOT returned — if you need
 * them, catch the error and inspect `err.partial` (always undefined
 * here; chain forms manually if you want per-step rollback).
 */

import { intro, outro, log } from "../decorations.js";
import { color } from "../style.js";
import {
  CancelledError,
  type PromptRuntimeOpts,
} from "../internal/runtime.js";
import { lazy } from "../internal/lazy-prompt.js";

type Awaitable<T> = T | PromiseLike<T>;

/**
 * A single form step. Either a (lazy) Promise from a prompt function,
 * or a callback that receives the accumulated answers and returns one.
 */
export type FormStep<T = unknown> =
  | Awaitable<T>
  | ((prev: Record<string, unknown>) => Awaitable<T>);

export type FormSteps = Record<string, FormStep<unknown>>;

/** Unwrap a step's payload type, whether it's a Promise or a thunk. */
type Unstep<S> = S extends FormStep<infer U> ? U : never;

export type FormResult<T extends FormSteps> = {
  [K in keyof T]: Unstep<T[K]>;
};

export interface FormConfig extends PromptRuntimeOpts {
  /** Title printed once above the wizard. */
  intro?: string;
  /** Closing message printed once below. */
  outro?: string;
  /** Show `Step N/M` between prompts. Default true. */
  showStep?: boolean;
}

export function form<T extends FormSteps>(
  steps: T,
  config: FormConfig = {},
): Promise<FormResult<T>> {
  return lazy(() => formImpl(steps, config));
}

async function formImpl<T extends FormSteps>(
  steps: T,
  config: FormConfig,
): Promise<FormResult<T>> {
  // Cheap pre-flight: if the caller aborted between constructing the
  // form lazy and awaiting it, fail before printing intro / touching
  // anything visible. Same shape as setupPrompt's pre-start guard.
  if (config.signal?.aborted) {
    throw new CancelledError("Form aborted before start");
  }

  const result = {} as Record<string, unknown>;
  const keys = Object.keys(steps);
  const total = keys.length;
  const output = config.output ?? process.stdout;

  if (config.intro) intro(config.intro, output);

  for (let i = 0; i < total; i++) {
    const key = keys[i]!;
    // Honor a caller-provided abort signal between steps. We can't
    // synchronously cancel a prompt that's already started running, so
    // check at step boundaries only — callers wanting in-prompt cancel
    // should also pass `signal` into each individual prompt config.
    if (config.signal?.aborted) {
      throw new CancelledError("Form aborted");
    }

    if (config.showStep !== false && total > 1) {
      log(color.dim(`Step ${i + 1}/${total}`), output);
    }

    const step = steps[key] as FormStep<unknown>;
    // Thunks let later steps depend on earlier answers. We can't tell
    // a thunk apart from a "prompt that happens to be a function" by
    // type alone, but every real prompt function in this library
    // returns a PromiseLike — so `typeof step === "function"` reliably
    // identifies a step-builder.
    const awaitable: Awaitable<unknown> =
      typeof step === "function"
        ? (step as (prev: Record<string, unknown>) => Awaitable<unknown>)(
            result,
          )
        : step;
    result[key] = await awaitable;
  }

  if (config.outro) outro(config.outro, output);

  return result as FormResult<T>;
}
