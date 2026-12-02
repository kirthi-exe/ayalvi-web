import { readFileSync } from "node:fs";
import { adminTestPassword } from "./tests/support/admin-fixture";
import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: "http://localhost:3100",
    launchOptions: {
      channel: "chrome",
      args: [
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
      ],
    },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile",
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: [
    {
      command: "node tests/support/admin-rpc-server.mjs",
      url: "http://127.0.0.1:3101/health",
      reuseExistingServer: false,
    },
    {
      command: "npm run start -- --port 3102",
      env: {
        WEBSITE_RATE_LIMIT_HMAC_KEY: Buffer.alloc(32, 7).toString("base64url"),
        ADMIN_DASHBOARD_PASSWORD: "",
        RESEND_API_KEY: "",
        WAITLIST_FROM_EMAIL: "",
        WAITLIST_COLLECTION_ENABLED: "false",
        WAITLIST_PRIVACY_EMAIL_ENABLED: "false",
        AYALVI_LEGAL_INFORMATION_JSON: "",
        SUPABASE_URL: "http://127.0.0.1:3101",
        SUPABASE_SECRET_KEY: "ayalvi-e2e-server-only-canary",
        REVIEW_SUPABASE_URL: "http://127.0.0.1:3101",
        REVIEW_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture_only",
      },
      url: "http://localhost:3102",
      reuseExistingServer: false,
    },
    {
      command: "npm run start -- --port 3100",
      env: {
        WEBSITE_RATE_LIMIT_HMAC_KEY: Buffer.alloc(32, 7).toString("base64url"),
        ADMIN_DASHBOARD_PASSWORD: adminTestPassword,
        WAITLIST_COLLECTION_ENABLED: "true",
        WAITLIST_PRIVACY_EMAIL_ENABLED: "false",
        AYALVI_LEGAL_INFORMATION_JSON: readFileSync(
          "tests/fixtures/legal_information.synthetic.json",
          "utf8",
        ),
        RESEND_API_KEY: "",
        REVIEW_SUPABASE_URL: "http://127.0.0.1:3101",
        REVIEW_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture_only",
        WAITLIST_FROM_EMAIL: "",
        SUPABASE_URL: "http://127.0.0.1:3101",
        SUPABASE_SECRET_KEY: "ayalvi-e2e-server-only-canary",
      },
      url: "http://localhost:3100",
      reuseExistingServer: false,
    },
  ],
  reporter: "list",
});
