// @vitest-environment node
import { it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}
it("guards database code with server-only and no public secret variable", () => {
  expect(readFileSync("lib/supabase/waitlist.ts", "utf8")).toMatch(
    /import ["']server-only["']/,
  );
  for (const path of [...files("components"), ...files("lib/analytics")])
    expect(readFileSync(path, "utf8")).not.toMatch(
      /WEBSITE_PUBLIC_DATABASE_URL|WEBSITE_ADMIN_DATABASE_URL|WAITLIST_EMAIL_TOKEN_KEYS_JSON|SUPABASE_SECRET_KEY|ADMIN_DASHBOARD_PASSWORD|REVIEW_SESSION_ENCRYPTION_KEY|RESEND_API_KEY|service_role/,
    );
});
it("contains no server secret in production client assets when built", () => {
  if (!existsSync(".next/static")) return;
  for (const path of files(".next/static").filter((p) => p.endsWith(".js")))
    expect(readFileSync(path, "utf8")).not.toMatch(
      /WEBSITE_PUBLIC_DATABASE_URL|WEBSITE_ADMIN_DATABASE_URL|WAITLIST_EMAIL_TOKEN_KEYS_JSON|SUPABASE_SECRET_KEY|ADMIN_DASHBOARD_PASSWORD|REVIEW_SESSION_ENCRYPTION_KEY|RESEND_API_KEY|AYALVI_BUILD_SECRET_CANARY|ayalvi-e2e-server-only-canary|E2E-only-admin-password/,
    );
}, 15000);

it("keeps admin credentials and data access server-only with no logging", () => {
  for (const file of [
    "lib/admin/session.ts",
    "lib/admin/data.ts",
    "lib/admin/auth.ts",
  ]) {
    const source = readFileSync(file, "utf8");
    expect(source).toMatch(/import ["']server-only["']/);
    expect(source).not.toMatch(/console\./);
  }
  for (const file of files("app/admin")) {
    let source = readFileSync(file, "utf8");
    if (file === join("app/admin", "verifications/session/route.ts"))
      source = source
        .replaceAll("console.warn(`REVIEW_LOGIN_FAIL reason=${reason}`);", "")
        .replace('console.info("REVIEW_LOGIN_OK");', "");
    expect(source).not.toMatch(/console\.|NEXT_PUBLIC_/);
  }
  expect(readFileSync("app/sitemap.ts", "utf8")).not.toContain("/admin");
  expect(readFileSync("components/layout/site.tsx", "utf8")).not.toContain(
    "/admin",
  );
});

it("proof encryption and invite templates stay behind the server-only boundary", () => {
  for (const file of files("lib/email"))
    expect(readFileSync(file, "utf8")).toMatch(/import ["']server-only["']/);
  for (const file of files("components"))
    expect(readFileSync(file, "utf8")).not.toMatch(
      /lib\/email|from ["']resend["']/,
    );
});

it("reviewer code never persists URLs, exposes server credentials or bypasses the Edge Function", () => {
  for (const path of files("lib/reviewer"))
    expect(readFileSync(path, "utf8")).not.toMatch(
      /SUPABASE_SECRET_KEY|service_role|\b(?:client|supabase)\.from\(|\.rpc\(|console\.|localStorage|sessionStorage/,
    );
  for (const path of files("components/reviewer"))
    expect(readFileSync(path, "utf8")).not.toMatch(
      /localStorage|sessionStorage|console\.|analytics|SUPABASE|createClient/,
    );
  expect(readFileSync("app/admin/verifications/page.tsx", "utf8")).toContain(
    "reviewerAccess",
  );
  expect(
    readFileSync("app/admin/verifications/page.tsx", "utf8"),
  ).not.toContain("signed_url");
});
