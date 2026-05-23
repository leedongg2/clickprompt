/**
 * `prompts` (terkelg) compatibility adapter.
 *
 * Migration:
 *   - import prompts from "prompts";
 *   + import prompts from "clickprompt/prompts";
 *
 * Supports the single-question and array-of-questions forms.
 * Covers the most common types: text, password, number, confirm,
 * select, multiselect, autocomplete, toggle.
 */

import { text } from "../components/text.js";
import { password } from "../components/password.js";
import { number } from "../components/number.js";
import { confirm } from "../components/confirm.js";
import { select } from "../components/select.js";
import { multiselect } from "../components/multiselect.js";
import { autocomplete } from "../components/autocomplete.js";
import { toggle } from "../components/toggle.js";
import { CancelledError } from "../internal/runtime.js";

export type PromptType =
  | "text"
  | "password"
  | "invisible"
  | "number"
  | "confirm"
  | "select"
  | "multiselect"
  | "autocomplete"
  | "toggle";

export interface PromptChoice {
  title: string;
  value?: unknown;
  description?: string;
  disabled?: boolean;
  selected?: boolean;
}

export interface PromptObject {
  type: PromptType;
  name: string;
  message: string;
  initial?: unknown;
  choices?: PromptChoice[];
  min?: number;
  max?: number;
  float?: boolean;
  active?: string;
  inactive?: string;
  validate?: (
    value: unknown,
  ) => boolean | string | Promise<boolean | string>;
}

export interface PromptsOptions {
  /** Called when the user cancels (Esc/Ctrl-C). */
  onCancel?: (prompt: PromptObject, answers: Record<string, unknown>) => boolean | void;
  /** Called after each answer. */
  onSubmit?: (
    prompt: PromptObject,
    answer: unknown,
    answers: Record<string, unknown>,
  ) => boolean | void;
}

/**
 * Run a single prompt or a list of prompts. Returns an `answers` object
 * keyed by each prompt's `name`.
 */
export async function prompts(
  questions: PromptObject | PromptObject[],
  options: PromptsOptions = {},
): Promise<Record<string, unknown>> {
  const list = Array.isArray(questions) ? questions : [questions];
  const answers: Record<string, unknown> = {};

  for (const q of list) {
    try {
      const answer = await runOne(q);
      answers[q.name] = answer;
      // terkelg/prompts: returning truthy from onSubmit aborts the chain.
      if (options.onSubmit?.(q, answer, answers)) break;
    } catch (err) {
      if (err instanceof CancelledError) {
        if (options.onCancel) {
          // terkelg: truthy return from onCancel aborts; falsy continues.
          if (options.onCancel(q, answers)) break;
          // Otherwise fall through to the next question in the chain.
        } else {
          // Default behavior when no onCancel: stop the chain.
          break;
        }
      } else {
        throw err;
      }
    }
  }

  return answers;
}

async function runOne(q: PromptObject): Promise<unknown> {
  const validateFn = q.validate
    ? async (val: string) => {
        const r = await q.validate!(val);
        if (r === true || r == null) return true;
        return typeof r === "string" ? r : "Invalid";
      }
    : undefined;

  switch (q.type) {
    case "text":
      return text({
        message: q.message,
        initial: q.initial as string | undefined,
        validate: validateFn,
      });

    case "password":
      return password({
        message: q.message,
        initial: q.initial as string | undefined,
        validate: validateFn,
      });

    case "invisible":
      return password({
        message: q.message,
        initial: q.initial as string | undefined,
        validate: validateFn,
        mask: "",
      });

    case "number":
      return number({
        message: q.message,
        initial: q.initial as number | undefined,
        min: q.min,
        max: q.max,
        float: q.float,
      });

    case "confirm":
      return confirm({
        message: q.message,
        initial: (q.initial as boolean | undefined) ?? false,
      });

    case "select": {
      const options = (q.choices ?? []).map((c) => ({
        label: c.title,
        value: c.value ?? c.title,
        hint: c.description,
        disabled: c.disabled,
      }));
      // terkelg/prompts: `initial` can be either the index (number) or
      // the value itself. Map both shapes onto our index-only API.
      let initialIdx = 0;
      if (typeof q.initial === "number") {
        initialIdx = q.initial;
      } else if (q.initial !== undefined) {
        const found = options.findIndex((o) => o.value === q.initial);
        if (found >= 0) initialIdx = found;
      }
      return select({
        message: q.message,
        options,
        initial: initialIdx,
      });
    }

    case "multiselect": {
      const options = (q.choices ?? []).map((c) => ({
        label: c.title,
        value: c.value ?? c.title,
        hint: c.description,
        disabled: c.disabled,
      }));
      const defaultSelected = (q.choices ?? [])
        .filter((c) => c.selected)
        .map((c) => c.value ?? c.title);
      return multiselect({
        message: q.message,
        options,
        defaultSelected,
        min: q.min,
        max: q.max,
      });
    }

    case "autocomplete": {
      const options = (q.choices ?? []).map((c) => ({
        label: c.title,
        value: c.value ?? c.title,
        hint: c.description,
        disabled: c.disabled,
      }));
      return autocomplete({
        message: q.message,
        options,
      });
    }

    case "toggle":
      return toggle({
        message: q.message,
        initial: (q.initial as boolean | undefined) ?? false,
        onLabel: q.active ?? "on",
        offLabel: q.inactive ?? "off",
      });

    default:
      throw new Error(`Unsupported prompt type: ${q.type}`);
  }
}

// Default export mirrors terkelg/prompts shape.
export default prompts;
