import { select, CancelledError } from "../dist/esm/index.js";

try {
  const region = await select({
    message: "Pick a deployment region",
    options: [
      { label: "us-east-1", value: "us-east-1", hint: "N. Virginia" },
      { label: "us-west-2", value: "us-west-2", hint: "Oregon" },
      { label: "eu-west-1", value: "eu-west-1", hint: "Ireland" },
      { label: "ap-northeast-2", value: "ap-northeast-2", hint: "Seoul" },
      { label: "ap-southeast-1", value: "ap-southeast-1", hint: "Singapore" },
      { label: "(disabled) sa-east-1", value: "sa-east-1", disabled: true },
    ],
    initial: 3,
  });
  console.log("→ Selected:", region);
} catch (err) {
  if (err instanceof CancelledError) {
    console.log("(cancelled)");
    process.exit(130);
  }
  throw err;
}
