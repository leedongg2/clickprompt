/**
 * Inquirer-compatible adapter.
 *
 * Lets users of `inquirer` or `@inquirer/prompts` migrate by changing
 * one import line:
 *
 *   - import { input, select, confirm } from "@inquirer/prompts";
 *   + import { input, select, confirm } from "clickprompt/inquirer";
 *
 * We expose the same function names with the same signatures (a single
 * config object returning a Promise). Mouse support comes for free.
 *
 * Not 1:1 with every Inquirer option — we cover the common ones. PRs
 * welcome for edge cases.
 */

import { select as selectImpl } from "../components/select.js";
import { multiselect as multiselectImpl } from "../components/multiselect.js";
import { text as textImpl } from "../components/text.js";
import { password as passwordImpl } from "../components/password.js";
import { confirm as confirmImpl } from "../components/confirm.js";
import { number as numberImpl } from "../components/number.js";

export interface InquirerChoice<T = unknown> {
  name: string;
  value: T;
  description?: string;
  disabled?: boolean | string;
  checked?: boolean;
}

export interface InquirerInputConfig {
  message: string;
  default?: string;
  validate?: (input: string) => boolean | string | Promise<boolean | string>;
  transformer?: (input: string) => string;
}

export interface InquirerSelectConfig<T = unknown> {
  message: string;
  choices: InquirerChoice<T>[];
  default?: T;
  pageSize?: number;
  loop?: boolean;
}

export interface InquirerConfirmConfig {
  message: string;
  default?: boolean;
}

export interface InquirerPasswordConfig {
  message: string;
  mask?: boolean | string;
  validate?: (input: string) => boolean | string | Promise<boolean | string>;
}

export interface InquirerNumberConfig {
  message: string;
  default?: number;
  min?: number;
  max?: number;
}

/** Inquirer's `input()` → clickprompt's `text()`. */
export function input(config: InquirerInputConfig): Promise<string> {
  if (config.transformer) {
    // text() renders the value verbatim, so display transformers don't
    // round-trip cleanly through clickprompt. Throw instead of silently
    // dropping the option — easier to migrate when failures surface.
    throw new Error(
      "clickprompt/inquirer: `transformer` is not supported. " +
        "Either remove it, or use clickprompt's `text({ mask })` for input masking.",
    );
  }
  return textImpl({
    message: config.message,
    initial: config.default,
    validate: config.validate
      ? async (val: string) => {
          const r = await config.validate!(val);
          if (r === false) return "Invalid";
          return r as string | true;
        }
      : undefined,
  });
}

/** Inquirer's `select()` → clickprompt's `select()`. */
export function select<T = unknown>(
  config: InquirerSelectConfig<T>,
): Promise<T> {
  const options = config.choices.map((c) => ({
    label: c.name,
    value: c.value,
    hint: c.description,
    disabled: Boolean(c.disabled),
  }));
  const initial =
    config.default !== undefined
      ? options.findIndex((o) => o.value === config.default)
      : 0;
  return selectImpl({
    message: config.message,
    options,
    initial: initial >= 0 ? initial : 0,
    pageSize: config.pageSize,
    loop: config.loop,
  });
}

/** Inquirer's `checkbox()` → clickprompt's `multiselect()`. */
export function checkbox<T = unknown>(
  config: InquirerSelectConfig<T>,
): Promise<T[]> {
  const options = config.choices.map((c) => ({
    label: c.name,
    value: c.value,
    hint: c.description,
    disabled: Boolean(c.disabled),
  }));
  const defaultSelected = config.choices
    .filter((c) => c.checked)
    .map((c) => c.value);
  return multiselectImpl({
    message: config.message,
    options,
    defaultSelected,
    pageSize: config.pageSize,
    loop: config.loop,
  });
}

/** Inquirer's `confirm()`. */
export function confirm(config: InquirerConfirmConfig): Promise<boolean> {
  return confirmImpl({
    message: config.message,
    initial: config.default,
  });
}

/** Inquirer's `password()`. */
export function password(config: InquirerPasswordConfig): Promise<string> {
  const mask =
    typeof config.mask === "string"
      ? config.mask
      : config.mask === false
        ? ""
        : "•";
  return passwordImpl({
    message: config.message,
    mask,
    validate: config.validate
      ? async (val: string) => {
          const r = await config.validate!(val);
          if (r === false) return "Invalid";
          return r as string | true;
        }
      : undefined,
  });
}

/** Inquirer's `number()`. */
export function number(config: InquirerNumberConfig): Promise<number> {
  return numberImpl({
    message: config.message,
    initial: config.default,
    min: config.min,
    max: config.max,
  });
}
