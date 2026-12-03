import { readFileSync, readdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter((file) => file && existsSync(file));
const secrets = [];
for (const file of readdirSync(".").filter((f) => /^\.env(?:\.|$)/.test(f))) {
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (
      match &&
      !match[1].startsWith("NEXT_PUBLIC_") &&
      /SECRET|PASSWORD|DATABASE_URL|TOKEN_KEYS_JSON|RESEND_API_KEY|PRIVATE_KEY|REVIEW_SESSION_ENCRYPTION_KEY|WEBSITE_RATE_LIMIT_HMAC_KEY/.test(
        match[1],
      )
    ) {
      const value = match[2].replace(/^['"]|['"]$/g, "");
      if (value.length >= 16) secrets.push(value);
      if (match[1].endsWith("TOKEN_KEYS_JSON")) {
        try {
          for (const key of Object.values(JSON.parse(value)))
            if (typeof key === "string" && key.length >= 16) secrets.push(key);
        } catch {
          /* unavailable local keyring */
        }
      }
    }
  }
}
const failures = [];
const inspect = (file, browser = false) => {
  const source = readFileSync(file, "utf8");
  if (secrets.some((s) => source.includes(s)))
    failures.push({ file, category: "local_secret_value" });
  if (
    /sb_secret_[A-Za-z0-9_-]{28,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(
      source,
    )
  )
    failures.push({ file, category: "privileged_credential" });
  if (
    browser &&
    /WEBSITE_PUBLIC_DATABASE_URL|WEBSITE_ADMIN_DATABASE_URL|WEBSITE_DATABASE_CA_PEM|WAITLIST_EMAIL_TOKEN_KEYS_JSON|WAITLIST_EMAIL_TOKEN_KEY_ID|WAITLIST_EMAIL_WORKER_DATABASE_URL|SUPABASE_SECRET_KEY|ADMIN_DASHBOARD_PASSWORD|REVIEW_SESSION_ENCRYPTION_KEY|WEBSITE_RATE_LIMIT_HMAC_KEY|RESEND_API_KEY|ayalvi-e2e-server-only-canary|E2E-only-admin-password|[A-Z]:[\\/]Users[\\/]/i.test(
      source,
    )
  )
    failures.push({ file, category: "browser_private_marker" });
  if (
    browser &&
    process.env.USERNAME &&
    source.toLowerCase().includes(process.env.USERNAME.toLowerCase())
  )
    failures.push({ file, category: "browser_local_identity" });
};
for (const file of files.filter((f) =>
  /\.(?:[cm]?[jt]sx?|json|md|html|svg|ya?ml)$/.test(f),
))
  inspect(file);
const walk = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
      )
    : [];
const generated = [
  ...walk(".next/static").filter((f) => /\.(?:js|css)$/.test(f)),
  ...walk(".next/server/app").filter((f) => f.endsWith(".html")),
];
if (!generated.length) throw Error("Build required before client-bundle scan");
for (const file of generated) inspect(file, true);
if (walk(".next/static").some((f) => f.endsWith(".map")))
  failures.push({ category: "public_source_map" });
const ignored = execFileSync(
  "git",
  ["check-ignore", ".env", ".env.test.local", ".audit/dependency-audit.json"],
  { encoding: "utf8" },
)
  .trim()
  .split(/\r?\n/);
if (
  ignored.length !== 3 ||
  files.some((f) => /^\.env(?:\.|$)/.test(f) && f !== ".env.example")
)
  failures.push({ category: "unignored_environment" });
if (failures.length) {
  console.error(JSON.stringify(failures));
  process.exitCode = 1;
} else
  console.log(
    `PASS: ${files.length} source files and ${generated.length} generated browser assets scanned. No secret values printed.`,
  );
