// Genuine website -> local Supabase Auth/TOTP/RPC/Edge integration.
// Requires an isolated copy of the backend in .tools/reviewer-integration,
// its local stack/functions running, and a synthetic production website build.
// Fixed loopback only. No .env, hosted project, real user, evidence or email.
import { spawn, spawnSync } from "node:child_process";
import {
  randomBytes,
  randomUUID,
  createHash,
  createCipheriv,
  createDecipheriv,
  createHmac,
} from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, delimiter } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";
const base = "http://127.0.0.1:55421",
  site = "http://localhost:3140",
  project = "ayalvi-website-mfa-local";
let checks = 0,
  phase = "startup",
  child,
  browser;
const users = [];
class CheckFailure extends Error {}
const check = (ok, label) => {
  if (!ok) throw new CheckFailure(label);
  checks++;
};
function command(name, args) {
  const r = spawnSync(name, args, { encoding: "utf8", timeout: 30000 });
  if (r.status !== 0) throw Error("Local command failed; output suppressed");
  return r.stdout.trim();
}
check(
  /^(npipe:|unix:)/.test(
    command("docker", [
      "context",
      "inspect",
      "--format",
      "{{.Endpoints.docker.Host}}",
    ]),
  ),
  "Docker must be local",
);
check(
  !process.env.DOCKER_HOST || /^(npipe:|unix:)/.test(process.env.DOCKER_HOST),
  "Docker override must be local",
);
const config = JSON.parse(
  command("supabase.exe", [
    "status",
    "--workdir",
    ".tools/reviewer-integration",
    "-o",
    "json",
  ]),
);
check(config.API_URL === base, "Require dedicated loopback stack");
check(
  readFileSync(
    ".tools/reviewer-integration/supabase/config.toml",
    "utf8",
  ).includes('project_id = "' + project + '"'),
  "Require dedicated project",
);
const anon = config.ANON_KEY,
  service = config.SERVICE_ROLE_KEY,
  key = randomBytes(32);
const env = {
  ...process.env,
  PATH: dirname(process.execPath) + delimiter + process.env.PATH,
};
for (const name of readdirSync(".").filter((n) => /^\.env(?:\.|$)/.test(n)))
  for (const m of readFileSync(name, "utf8").matchAll(
    /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm,
  ))
    env[m[1]] = "";
Object.assign(env, {
  REVIEW_SUPABASE_URL: base,
  REVIEW_SUPABASE_PUBLISHABLE_KEY: anon,
  REVIEW_SESSION_ENCRYPTION_KEY: key.toString("base64url"),
  SUPABASE_URL: base,
  SUPABASE_SECRET_KEY: "synthetic-unused-server-canary",
  ADMIN_DASHBOARD_PASSWORD: "",
  RESEND_API_KEY: "",
  WAITLIST_COLLECTION_ENABLED: "false",
  WAITLIST_PRIVACY_EMAIL_ENABLED: "false",
  AYALVI_LEGAL_INFORMATION_JSON: "",
  NEXT_PUBLIC_SITE_URL: site,
  NEXT_TELEMETRY_DISABLED: "1",
});
const cookie = "__Secure-ayalvi-reviewer";
class Jar {
  values = new Map();
  copy() {
    const j = new Jar();
    j.values = new Map(this.values);
    return j;
  }
  accept(res) {
    for (const raw of res.headers.getSetCookie()) {
      const pair = raw.split(";")[0],
        i = pair.indexOf("="),
        name = pair.slice(0, i),
        value = pair.slice(i + 1);
      if (/max-age=0(?:;|$)/i.test(raw)) this.values.delete(name);
      else this.values.set(name, value);
    }
  }
  header() {
    return [...this.values].map(([n, v]) => n + "=" + v).join("; ");
  }
  session() {
    const handle = this.values.get(cookie);
    const entries = [...this.values]
      .filter(([n]) => n.startsWith(cookie + "-" + handle + "-"))
      .sort(
        ([a], [b]) => Number(b.split("-").at(-1)) - Number(a.split("-").at(-1)),
      );
    const [name, value] = entries[0],
      revision = Number(name.split("-").at(-1)),
      raw = Buffer.from(value, "base64url"),
      d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    d.setAAD(
      Buffer.from("reviewer:v1:" + base + ":" + handle + ":" + revision),
    );
    d.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString(),
    );
  }
  context() {
    return createHash("sha256")
      .update(this.values.get(cookie))
      .digest("base64url");
  }
  forceNearExpiry() {
    const s = this.session();
    s.expires = Math.floor(Date.now() / 1000) + 1;
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(
      Buffer.from("reviewer:v1:" + base + ":" + s.handle + ":" + s.revision),
    );
    const bytes = Buffer.concat([c.update(JSON.stringify(s)), c.final()]);
    this.values.set(
      cookie + "-" + s.handle + "-" + s.revision,
      Buffer.concat([iv, c.getAuthTag(), bytes]).toString("base64url"),
    );
  }
}
async function backend(
  path,
  { admin = false, body, method = "POST", token } = {},
) {
  check(path.startsWith("/") && !path.startsWith("//"), "Bound local path");
  const res = await fetch(base + path, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(25000),
    headers: {
      apikey: admin ? service : anon,
      Authorization: "Bearer " + (admin ? service : (token ?? anon)),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res;
}
async function user(reviewer) {
  const email = "website-local-" + randomUUID() + "@example.invalid",
    password = "Local-" + randomUUID() + "!";
  const r = await backend("/auth/v1/admin/users", {
    admin: true,
    body: {
      email,
      password,
      email_confirm: true,
      app_metadata: { ayalvi_reviewer: reviewer },
    },
  });
  check(r.ok, "Create only synthetic local account");
  const data = await r.json();
  users.push(data.id);
  return { id: data.id, email, password };
}
async function website(
  jar,
  path,
  body,
  status = 200,
  context = jar.values.has(cookie) ? jar.context() : "",
) {
  const res = await fetch(site + path, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(30000),
    headers: {
      Origin: site,
      Cookie: jar.header(),
      "Content-Type": "application/json",
      "X-Reviewer-Context": context,
    },
    body: JSON.stringify(body),
  });
  check(
    res.status === status,
    phase + ": website status expected " + status + " got " + res.status,
  );
  jar.accept(res);
  check(res.headers.get("cache-control")?.includes("no-store"), "API no-store");
  return res;
}
async function login(jar, u, success = true) {
  const res = await fetch(site + "/admin/verifications/session", {
    method: "POST",
    redirect: "manual",
    headers: {
      Origin: site,
      Cookie: jar.header(),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ email: u.email, password: u.password }),
  });
  check(res.status === 303, "Login redirect");
  check(
    res.headers.get("location")?.endsWith(success ? "/mfa" : "/login?error=1"),
    "Login privacy-safe destination",
  );
  jar.accept(res);
  return res;
}
function totp(secret, offset = 0) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret)
    bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const bytes = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))),
    counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const h = createHmac("sha1", bytes).update(counter).digest(),
    i = h[h.length - 1] & 15;
  return ((h.readUInt32BE(i) & 0x7fffffff) % 1000000)
    .toString()
    .padStart(6, "0");
}
try {
  child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "localhost",
      "--port",
      "3140",
    ],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  // Consume without retaining request output or credentials.
  const diagnostic = (data) => {
    const safe = data
      .toString()
      .match(/REVIEW_LOGIN_(?:OK|FAIL reason=[a-z_]+)/g);
    if (safe) for (const line of safe) console.log(line);
  };
  child.stdout.on("data", diagnostic);
  child.stderr.on("data", diagnostic);
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      ready = (
        await fetch(site + "/admin/verifications/login", {
          signal: AbortSignal.timeout(1000),
        })
      ).ok;
    } catch {}
    if (ready) break;
    await delay(500);
  }
  check(ready, "Isolated website ready");
  const a = await user(true),
    b = await user(true),
    other = await user(false);
  let jar = new Jar();
  phase = "AAL1 denial";
  await login(jar, a);
  const restricted = jar.session();
  check(!restricted.elevated, "Password only remains restricted");
  check(
    !jar.header().includes(restricted.access) &&
      !jar.header().includes(restricted.refresh),
    "Both tokens encrypted in cookies",
  );
  const denied = await website(
    jar,
    "/admin/verifications/review",
    { action: "list" },
    403,
  );
  check(
    (await denied.json()).code === "reviewer_mfa_required",
    "AAL1 direct API denial",
  );
  const state = await (
    await website(jar, "/admin/verifications/mfa/action", { action: "status" })
  ).json();
  check(state.factors.length === 0 && !state.pending, "No initial factors");
  phase = "real TOTP enrollment";
  const setup = await (
    await website(jar, "/admin/verifications/mfa/action", { action: "enroll" })
  ).json();
  check(
    setup.qr.startsWith("data:image/svg+xml;base64,"),
    "Genuine QR supplied",
  );
  check(/^[A-Z2-7]+$/.test(setup.secret), "Genuine TOTP secret");
  const pending = await (
    await website(jar, "/admin/verifications/mfa/action", { action: "status" })
  ).json();
  check(
    pending.pending && !pending.secret && !pending.qr,
    "Interrupted setup resumes without redisclosing secret",
  );
  const restarted = await (
    await website(jar, "/admin/verifications/mfa/action", { action: "enroll" })
  ).json();
  check(
    restarted.secret !== setup.secret,
    "Restart replaces only abandoned setup",
  );
  const expired = await website(
    jar,
    "/admin/verifications/mfa/action",
    { action: "verify", code: totp(restarted.secret, -6) },
    400,
  );
  check(
    (await expired.json()).code === "reviewer_mfa_code_invalid",
    "Expired code rejected safely",
  );
  const invalid = await website(
    jar,
    "/admin/verifications/mfa/action",
    { action: "verify", code: "abcdef" },
    400,
  );
  check(!(await invalid.text()).includes("abcdef"), "Invalid code not echoed");
  const verified = await website(jar, "/admin/verifications/mfa/action", {
    action: "verify",
    code: totp(restarted.secret),
  });
  check(
    (await verified.json()).next === "review",
    "Actual TOTP authorizes website",
  );
  check(jar.session().elevated, "Persist real elevated session");
  phase = "actual Edge authorization";
  const list = await website(jar, "/admin/verifications/review", {
    action: "list",
  });
  check(Array.isArray((await list.json()).reviews), "Real Edge list shape");
  phase = "concurrent genuine refresh";
  jar.forceNearExpiry();
  const left = jar.copy(),
    right = jar.copy(),
    oldRevision = jar.session().revision;
  const results = await Promise.all([
    website(left, "/admin/verifications/session/refresh", {}),
    website(right, "/admin/verifications/session/refresh", {}),
  ]);
  for (const r of results)
    check((await r.json()).next === "review", "AAL2 survives refresh");
  jar = left;
  check(jar.session().revision > oldRevision, "Session rotated atomically");
  check(
    JSON.parse(Buffer.from(jar.session().access.split(".")[1], "base64url"))
      .aal === "aal2",
    "Refreshed real JWT is AAL2",
  );
  await website(jar, "/admin/verifications/review", { action: "list" });
  phase = "real browser authorized shell";
  browser = await chromium.launch({
    channel: "chrome",
    args: [
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
    ],
  });
  const context = await browser.newContext();
  await context.addCookies(
    [...jar.values].map(([name, value]) => ({
      name,
      value,
      domain: "localhost",
      path: "/admin/verifications",
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
    })),
  );
  const page = await context.newPage();
  await page.goto(site + "/admin/verifications");
  await page
    .getByRole("heading", { name: "Profile verification", exact: true })
    .waitFor();
  await page.getByText("No pending reviews", { exact: true }).waitFor();
  check(
    (await page.locator("video").count()) === 0,
    "Empty genuine queue shows no media",
  );
  check(
    !(await page.content()).includes(jar.session().access),
    "No JWT in rendered HTML",
  );
  const replay = jar.copy();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForURL("**/admin/verifications/login");
  check(page.url().endsWith("/login"), "Genuine logout acknowledged");
  const revoked = await website(
    replay,
    "/admin/verifications/review",
    { action: "list" },
    401,
  );
  check(
    (await revoked.json()).code === "reviewer_session_invalid",
    "Revoked JWT rejected before expiry",
  );
  phase = "account switch";
  const switched = new Jar();
  await login(switched, b);
  const oldContext = jar.context();
  await website(
    switched,
    "/admin/verifications/mfa/action",
    { action: "status" },
    409,
    oldContext,
  );
  check(
    switched.session().handle !== jar.session().handle,
    "Different account selection",
  );
  phase = "role removal";
  const changed = await backend("/auth/v1/admin/users/" + b.id, {
    admin: true,
    method: "PUT",
    body: { app_metadata: { ayalvi_reviewer: false } },
  });
  check(changed.ok, "Remove only synthetic reviewer role");
  const removed = await website(
    switched,
    "/admin/verifications/mfa/action",
    { action: "status" },
    403,
  );
  check(
    (await removed.json()).code === "reviewer_access_required",
    "Authoritative current role removal",
  );
  phase = "non-reviewer denial";
  const publicJar = new Jar();
  await login(publicJar, other, false);
  check(!publicJar.values.has(cookie), "Non-reviewer gets no reviewer session");
  phase = "existing factor";
  const existing = new Jar();
  await login(existing, a);
  const factors = await (
    await website(existing, "/admin/verifications/mfa/action", {
      action: "status",
    })
  ).json();
  check(
    factors.factors.length === 1 && !factors.pending,
    "Verified factor offered, no re-enrollment",
  );
  // A verified factor cannot be replaced from AAL1.
  await website(
    existing,
    "/admin/verifications/mfa/action",
    { action: "enroll" },
    400,
  );
  check(
    (
      await website(existing, "/admin/verifications/mfa/action", {
        action: "verify",
        choice: "0",
        code: totp(restarted.secret),
      })
    ).ok,
    "Existing factor verifies with real Auth",
  );

  phase = "active account replacement";
  const replaced = existing.copy();
  const restoredRole = await backend("/auth/v1/admin/users/" + b.id, {
    admin: true,
    method: "PUT",
    body: { app_metadata: { ayalvi_reviewer: true } },
  });
  check(restoredRole.ok, "Restore only synthetic role for account switch test");
  await login(existing, b);
  await website(
    existing,
    "/admin/verifications/mfa/action",
    { action: "status" },
    409,
    replaced.context(),
  );
  const previousDenied = await website(
    replaced,
    "/admin/verifications/review",
    { action: "list" },
    401,
  );
  check(
    (await previousDenied.json()).code === "reviewer_session_invalid",
    "Account switching revokes the previous provider session",
  );
  console.log(
    "PASS: " +
      checks +
      " genuine local website/Auth/MFA/RPC/Edge/browser assertions. No hosted requests or email.",
  );
} catch (error) {
  console.error(
    "FAIL: local reviewer integration at " +
      phase +
      (error instanceof CheckFailure
        ? ": " + error.message
        : " (provider output suppressed)."),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const id of users) {
    try {
      const r = await backend("/auth/v1/admin/users/" + id, {
        admin: true,
        method: "DELETE",
      });
      if (!r.ok) throw Error();
    } catch {
      console.error("Local synthetic account cleanup failed.");
      process.exitCode = 1;
    }
  }
  child?.kill();
}
