// Drop-in migration from @inquirer/prompts:
//
//   - import { input, select, confirm } from "@inquirer/prompts";
//   + import { input, select, confirm } from "clickprompt/inquirer";
//
// Same API. Mouse support comes for free.

import { input, select, confirm, checkbox } from "../dist/esm/adapters/inquirer.js";

const name = await input({
  message: "What is your name?",
  default: "world",
});

const pkgManager = await select({
  message: "Which package manager?",
  choices: [
    { name: "npm", value: "npm" },
    { name: "pnpm", value: "pnpm", description: "fast, disk efficient" },
    { name: "yarn", value: "yarn" },
    { name: "bun", value: "bun", description: "the new hotness" },
  ],
});

const tooling = await checkbox({
  message: "Pick tooling",
  choices: [
    { name: "ESLint", value: "eslint", checked: true },
    { name: "Prettier", value: "prettier", checked: true },
    { name: "Husky", value: "husky" },
  ],
});

const ok = await confirm({
  message: "Continue?",
  default: true,
});

console.log({ name, pkgManager, tooling, ok });
