import { multiselect, CancelledError } from "../dist/esm/index.js";

try {
  const features = await multiselect({
    message: "Pick features to enable",
    options: [
      { label: "Authentication", value: "auth" },
      { label: "Database", value: "db" },
      { label: "Email service", value: "email" },
      { label: "File storage", value: "storage" },
      { label: "Analytics", value: "analytics" },
      { label: "Payment integration", value: "payment" },
    ],
    defaultSelected: ["auth", "db"],
    min: 1,
  });
  console.log("→ Enabled:", features);
} catch (err) {
  if (err instanceof CancelledError) {
    console.log("(cancelled)");
    process.exit(130);
  }
  throw err;
}
