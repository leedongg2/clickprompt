import {
  intro,
  outro,
  text,
  password,
  confirm,
  number,
  select,
  multiselect,
  autocomplete,
  toggle,
  spinner,
  CancelledError,
} from "../dist/esm/index.js";

try {
  intro("clickprompt demo");

  const name = await text({
    message: "Project name",
    placeholder: "my-awesome-cli",
    validate: (v) => (v.length >= 3 ? true : "Need at least 3 chars"),
  });

  const framework = await select({
    message: "Framework",
    options: [
      { label: "Next.js", value: "next", hint: "React, full stack" },
      { label: "Astro", value: "astro", hint: "Content + islands" },
      { label: "SvelteKit", value: "sveltekit", hint: "Fast + small" },
      { label: "Vite + React", value: "vite-react" },
      { label: "Nuxt", value: "nuxt", hint: "Vue, full stack" },
    ],
  });

  const features = await multiselect({
    message: "Add features",
    options: [
      { label: "TypeScript", value: "ts" },
      { label: "ESLint + Prettier", value: "lint" },
      { label: "Tailwind CSS", value: "tw" },
      { label: "Vitest", value: "test" },
      { label: "Docker", value: "docker" },
    ],
    defaultSelected: ["ts", "lint"],
  });

  const region = await autocomplete({
    message: "Deploy region (type to search)",
    options: [
      { label: "us-east-1", value: "us-east-1", hint: "N. Virginia" },
      { label: "us-east-2", value: "us-east-2", hint: "Ohio" },
      { label: "us-west-1", value: "us-west-1", hint: "N. California" },
      { label: "us-west-2", value: "us-west-2", hint: "Oregon" },
      { label: "eu-west-1", value: "eu-west-1", hint: "Ireland" },
      { label: "eu-central-1", value: "eu-central-1", hint: "Frankfurt" },
      { label: "ap-northeast-1", value: "ap-northeast-1", hint: "Tokyo" },
      { label: "ap-northeast-2", value: "ap-northeast-2", hint: "Seoul" },
      { label: "ap-southeast-1", value: "ap-southeast-1", hint: "Singapore" },
      { label: "sa-east-1", value: "sa-east-1", hint: "São Paulo" },
    ],
  });

  const port = await number({
    message: "Port",
    initial: 3000,
    min: 1024,
    max: 65535,
    float: false,
  });

  const notifications = await toggle({
    message: "Email notifications",
    initial: true,
  });

  const pw = await password({
    message: "Admin password",
    validate: (v) => (v.length >= 8 ? true : "At least 8 chars"),
  });

  const ok = await confirm({
    message: "Create project with these settings?",
    initial: true,
  });

  if (!ok) {
    outro("Cancelled.");
    process.exit(0);
  }

  const s = spinner();
  s.start("Generating project");
  await new Promise((r) => setTimeout(r, 800));
  s.message("Installing dependencies");
  await new Promise((r) => setTimeout(r, 800));
  s.message("Setting up Git");
  await new Promise((r) => setTimeout(r, 500));
  s.stop("Project ready", true);

  console.log({ name, framework, features, region, port, notifications, hasPassword: pw.length > 0 });
  outro("Run `cd " + name + " && npm install`");
} catch (err) {
  if (err instanceof CancelledError) {
    console.log("(cancelled)");
    process.exit(130);
  }
  throw err;
}
