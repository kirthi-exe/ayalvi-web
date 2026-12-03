// Never inherit project credentials into local build/browser validation.
import { readFileSync, readdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { delimiter, dirname, join } from "node:path";
const require = createRequire(import.meta.url);
const commands = {
  build: [require.resolve("next/dist/bin/next"), "build"],
  test: [
    join(dirname(require.resolve("vitest/package.json")), "vitest.mjs"),
    "run",
  ],
  browser: [require.resolve("@playwright/test/cli"), "test"],
  start: [require.resolve("next/dist/bin/next"), "start", "--port", "3100"],
};
const command = commands[process.argv[2]];
if (!command) throw Error("Expected build, test, browser or start");
const sqlFixture = Object.fromEntries(
  [
    "WEBSITE_PUBLIC_DATABASE_URL",
    "WEBSITE_ADMIN_DATABASE_URL",
    "WEBSITE_DATABASE_CA_PEM",
  ].map((k) => [k, process.env[k] ?? ""]),
);
const env = { ...process.env };
env.PATH = `${dirname(process.execPath)}${delimiter}${env.PATH ?? ""}`;
for (const name of readdirSync(".").filter((n) => /^\.env(?:\.|$)/.test(n))) {
  for (const match of readFileSync(name, "utf8").matchAll(
    /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm,
  ))
    env[match[1]] = "";
}
Object.assign(env, {
  WEBSITE_PUBLIC_DATABASE_URL: "",
  WEBSITE_ADMIN_DATABASE_URL: "",
  WEBSITE_DATABASE_CA_PEM: "",
  WAITLIST_EMAIL_TOKEN_KEYS_JSON: "",
  WAITLIST_EMAIL_TOKEN_KEY_ID: "",
  WEBSITE_RATE_LIMIT_HMAC_KEY: Buffer.alloc(32, 7).toString("base64url"),
  REVIEW_SUPABASE_URL: "http://127.0.0.1:3101",
  REVIEW_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture_only",
  REVIEW_SESSION_ENCRYPTION_KEY: Buffer.from(
    "ayalvi-fixture-session-key-only!",
  ).toString("base64url"),
  ADMIN_DASHBOARD_PASSWORD: "",
  WAITLIST_PRIVACY_EMAIL_ENABLED: "false",
  WAITLIST_COLLECTION_ENABLED: "false",
  AYALVI_LEGAL_INFORMATION_JSON: "",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3100",
  NEXT_PUBLIC_ANALYTICS_ENABLED: "false",
  NEXT_PUBLIC_INSTAGRAM_URL: "",
  NEXT_PUBLIC_TIKTOK_URL: "",
  NEXT_PUBLIC_CONTACT_EMAIL: "",
  NEXT_TELEMETRY_DISABLED: "1",
});
if (process.argv[2] === "browser") {
  for (const [name, role] of [
    ["WEBSITE_PUBLIC_DATABASE_URL", "ayalvi_web_public"],
    ["WEBSITE_ADMIN_DATABASE_URL", "ayalvi_web_admin"],
  ]) {
    let url;
    try {
      url = new URL(sqlFixture[name]);
    } catch {
      throw Error(
        "Run the existing isolated local integration harness with --browser",
      );
    }
    if (
      url.hostname !== "localhost" ||
      url.port !== "55422" ||
      url.username !== role ||
      url.pathname !== "/postgres" ||
      url.search ||
      url.hash
    )
      throw Error("Browser SQL fixture must use the existing loopback project");
  }
  if (!sqlFixture.WEBSITE_DATABASE_CA_PEM.includes("BEGIN CERTIFICATE"))
    throw Error("Local TLS fixture required");
  Object.assign(env, sqlFixture);
}
// Browser fixtures explicitly opt into synthetic legal/collection configuration
// in playwright.config.ts. The default build remains closed.
const child = spawn(process.execPath, [...command, ...process.argv.slice(3)], {
  env,
  stdio: "inherit",
});
child.on("error", () => {
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
