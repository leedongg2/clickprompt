/**
 * form() demo — multi-step wizard built from clickprompt primitives.
 *
 * Sequential by construction: even though the prompts look like they
 * run all at once inside the form({...}) literal, each one starts only
 * when form awaits it. No stdin race.
 *
 * Try:
 *   • Fill out each step (mouse + keyboard both work)
 *   • Esc on any step cancels the whole form
 *   • Step "license" reads from `name` via a thunk
 */

import {
  form,
  text,
  select,
  multiselect,
  confirm,
  reorder,
  CancelledError,
} from "../dist/esm/index.js";

try {
  const result = await form(
    {
      name: text({
        message: "Project name",
        placeholder: "my-app",
      }),

      framework: select({
        message: "Framework",
        options: [
          { label: "React",   value: "react" },
          { label: "Vue",     value: "vue" },
          { label: "Svelte",  value: "svelte" },
          { label: "Solid",   value: "solid" },
          { label: "Vanilla", value: "vanilla" },
        ],
      }),

      features: multiselect({
        message: "Features",
        options: [
          { label: "TypeScript",      value: "ts" },
          { label: "ESLint",          value: "eslint" },
          { label: "Prettier",        value: "prettier" },
          { label: "Vitest",          value: "vitest" },
          { label: "GitHub Actions",  value: "gha" },
        ],
        defaultSelected: ["ts", "eslint"],
      }),

      pipeline: reorder({
        message: "CI pipeline order",
        options: [
          { label: "Install",   value: "install" },
          { label: "Lint",      value: "lint" },
          { label: "Typecheck", value: "types" },
          { label: "Test",      value: "test" },
          { label: "Build",     value: "build" },
          { label: "Deploy",    value: "deploy" },
        ],
      }),

      // Dynamic step: receives the accumulated answers and returns
      // a new prompt — license question depends on the project name.
      confirmLicense: ({ name }) =>
        confirm({
          message: `Add MIT LICENSE to "${name}"?`,
          initial: true,
        }),
    },
    {
      intro: "create-app",
      outro: "All set! Run `npm install` to begin.",
    },
  );

  console.log("\nResult:");
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  if (err instanceof CancelledError) {
    console.log("(cancelled)");
    process.exit(130);
  }
  throw err;
}
