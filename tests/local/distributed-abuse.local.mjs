// Genuine local Next.js -> PostgreSQL/Auth/Edge checks. No hosted fallback.
// Reuses the existing ignored .tools/reviewer-integration project, port 55421.
// Requires a fresh, empty stack with all 55 backend migrations and functions.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID, createHash, createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, delimiter, join } from "node:path";
import { homedir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

const project = "ayalvi-website-mfa-local",
  backend = "http://127.0.0.1:55421";
const sites = [3144, 3145, 3146].map((port) => `http://localhost:${port}`);
const children = [],
  users = [],
  emails = [];
const run = randomUUID().replaceAll("-", "");
const hmac = randomBytes(32).toString("base64url"),
  adminPassword = randomBytes(32).toString("base64url");
let checks = 0,
  phase = "preflight",
  authorized = false,
  emptyStack = false,
  service,
  anon;
class CheckFailure extends Error {}
function check(ok, label) {
  if (!ok) throw new CheckFailure(label);
  checks++;
}
function command(name, args, input) {
  const result = spawnSync(name, args, {
    input,
    encoding: "utf8",
    timeout: 30000,
    windowsHide: true,
  });
  if (result.status !== 0)
    throw new CheckFailure("Local command failed; private output suppressed");
  return result.stdout.trim();
}
function sql(text) {
  if (!authorized)
    throw new CheckFailure("Isolated local database not authorized");
  return command(
    "docker",
    [
      "exec",
      "-i",
      `supabase_db_${project}`,
      "psql",
      "-X",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      "-",
    ],
    text,
  );
}
const quote = (text) => "'" + text.replaceAll("'", "''") + "'";
const reset = (operation) =>
  sql(
    `update private.website_budgets set accepted=0,subject_count=0,subjects='{}',window_start='-infinity' where operation=${quote(operation)};`,
  );
async function rest(name, body, key = service) {
  return fetch(`${backend}/rest/v1/rpc/${name}`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
async function post(
  site,
  path,
  body,
  { cookie = "", form = false, spoof = {} } = {},
) {
  return fetch(site + path, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(30000),
    headers: {
      Origin: site,
      Cookie: cookie,
      "Content-Type": form
        ? "application/x-www-form-urlencoded"
        : "application/json",
      ...spoof,
    },
    body: form ? new URLSearchParams(body) : JSON.stringify(body),
  });
}
function retry(response) {
  check(response.status === 429, "Shared quota returns HTTP 429");
  check(
    /^[1-9][0-9]{0,2}$/.test(response.headers.get("Retry-After") ?? "") &&
      Number(response.headers.get("Retry-After")) <= 900,
    "Bounded numeric retry header",
  );
  check(
    response.headers.get("cache-control")?.includes("no-store"),
    "Throttle is not cached",
  );
}
const entry = (email, referral) => ({
  email,
  city_region: "Local synthetic",
  gender: "Woman",
  interested_in: "Men",
  is_18_plus: true,
  ...(referral ? { referral_code: referral } : {}),
});
function email() {
  const value = `website-budget-${run}-${emails.length}@example.invalid`;
  emails.push(value);
  return value;
}
async function signup(site, address, referral, options) {
  return post(site, "/api/waitlist", entry(address, referral), options);
}
function totp(secret) {
  let bits = "";
  for (const c of secret)
    bits += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
      .indexOf(c)
      .toString(2)
      .padStart(5, "0");
  const bytes = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))),
    counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", bytes).update(counter).digest(),
    offset = h[h.length - 1] & 15;
  return ((h.readUInt32BE(offset) & 0x7fffffff) % 1000000)
    .toString()
    .padStart(6, "0");
}
class Jar {
  values = new Map();
  accept(response) {
    for (const raw of response.headers.getSetCookie()) {
      const pair = raw.split(";")[0],
        i = pair.indexOf("=");
      if (/max-age=0(?:;|$)/i.test(raw)) this.values.delete(pair.slice(0, i));
      else this.values.set(pair.slice(0, i), pair.slice(i + 1));
    }
  }
  header() {
    return [...this.values].map(([key, value]) => `${key}=${value}`).join("; ");
  }
  context() {
    return createHash("sha256")
      .update(this.values.get("__Secure-ayalvi-reviewer"))
      .digest("base64url");
  }
}
async function review(jar, path, body, expected = 200) {
  const response = await post(sites[0], `/admin/verifications/${path}`, body, {
    cookie: jar.header(),
    spoof: { "X-Reviewer-Context": jar.context() },
  });
  check(
    response.status === expected,
    `${phase}: reviewer expected ${expected}, got ${response.status}`,
  );
  jar.accept(response);
  return response;
}
async function proof(address, purpose) {
  const token = randomBytes(32).toString("base64url");
  const response = await rest("prepare_waitlist_mailbox_proof", {
    requested_email: address,
    requested_purpose: purpose,
    requested_hash: createHash("sha256").update(token).digest("hex"),
    p_subject_hash: createHash("sha256").update(randomUUID()).digest("hex"),
  });
  check(
    response.ok && (await response.json()) === true,
    "Owned local proof issued without email",
  );
  return token;
}
try {
  check(
    /^(npipe:|unix:)/.test(
      command("docker", [
        "context",
        "inspect",
        "--format",
        "{{.Endpoints.docker.Host}}",
      ]),
    ),
    "Docker daemon must be local",
  );
  check(
    !process.env.DOCKER_HOST || /^(npipe:|unix:)/.test(process.env.DOCKER_HOST),
    "No remote Docker override",
  );
  check(
    readFileSync(
      ".tools/reviewer-integration/supabase/config.toml",
      "utf8",
    ).includes(`project_id = "${project}"`),
    "Dedicated existing local project",
  );
  const cli = join(homedir(), "scoop/apps/supabase/2.116.0/supabase.exe");
  const config = JSON.parse(
    command(cli, [
      "status",
      "--workdir",
      ".tools/reviewer-integration",
      "-o",
      "json",
    ]),
  );
  check(config.API_URL === backend, "Require exact loopback API");
  service = config.SERVICE_ROLE_KEY;
  anon = config.ANON_KEY;
  authorized = true;
  check(
    sql(
      "select (select count(*) from supabase_migrations.schema_migrations)||'|'||(select count(*) from auth.users)||'|'||(select count(*) from public.waitlist_entries);",
    ) === "55|0|0",
    "Require 55 migrations and no existing users or waitlist data",
  );
  check(
    sql("select enabled from private.waitlist_collection_control;") === "f",
    "Local collection initially paused",
  );
  emptyStack = true;
  const env = {
    ...process.env,
    PATH: dirname(process.execPath) + delimiter + process.env.PATH,
  };
  for (const file of readdirSync(".").filter((f) => /^\.env(?:\.|$)/.test(f)))
    for (const match of readFileSync(file, "utf8").matchAll(
      /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm,
    ))
      env[match[1]] = "";
  Object.assign(env, {
    VERCEL: "",
    WEBSITE_RATE_LIMIT_HMAC_KEY: hmac,
    SUPABASE_URL: backend,
    SUPABASE_SECRET_KEY: service,
    REVIEW_SUPABASE_URL: backend,
    REVIEW_SUPABASE_PUBLISHABLE_KEY: anon,
    REVIEW_SESSION_ENCRYPTION_KEY: randomBytes(32).toString("base64url"),
    ADMIN_DASHBOARD_PASSWORD: adminPassword,
    RESEND_API_KEY: "",
    WAITLIST_FROM_EMAIL: "",
    WAITLIST_PRIVACY_EMAIL_ENABLED: "true",
    WAITLIST_COLLECTION_ENABLED: "true",
    AYALVI_LEGAL_INFORMATION_JSON: readFileSync(
      "tests/fixtures/legal_information.synthetic.json",
      "utf8",
    ),
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_ANALYTICS_ENABLED: "false",
  });
  for (const [i, site] of sites.entries()) {
    const child = spawn(
      process.execPath,
      [
        "node_modules/next/dist/bin/next",
        "start",
        "--hostname",
        "localhost",
        "--port",
        new URL(site).port,
      ],
      {
        env: {
          ...env,
          NEXT_PUBLIC_SITE_URL: site,
          WAITLIST_COLLECTION_ENABLED: i === 2 ? "false" : "true",
        },
        stdio: ["ignore", "ignore", "ignore"],
        windowsHide: true,
      },
    );
    children.push(child);
    let ready = false;
    for (let n = 0; n < 60; n++) {
      try {
        ready = (
          await fetch(site + "/admin/login", {
            signal: AbortSignal.timeout(1000),
          })
        ).ok;
      } catch {}
      if (ready) break;
      await delay(500);
    }
    check(ready, "Independent website process ready");
  }
  phase = "collection gates";
  const owner = email();
  const paused = await signup(sites[0], owner);
  check(
    paused.status === 503 &&
      (await paused.json()).code === "registration_paused",
    "Website enabled, backend paused blocks direct API",
  );
  sql("update private.waitlist_collection_control set enabled=true;");
  check(
    (await signup(sites[2], email())).status === 503,
    "Website paused, backend enabled blocks direct API",
  );
  check(
    sql("select count(*) from public.waitlist_entries;") === "0",
    "Both pauses create no rows",
  );
  for (const name of ["join_waitlist", "submit_waitlist_private"]) {
    const response = await rest(
      name,
      { p_entry: entry(owner) },
      name === "join_waitlist" ? service : anon,
    );
    check(!response.ok, "Legacy/anonymous direct registration denied");
  }
  check(
    !(
      await rest(
        "submit_waitlist_private",
        { p_entry: entry(owner), p_subject_hash: "a".repeat(64) },
        anon,
      )
    ).ok,
    "Current private registration RPC denies anonymous execution",
  );
  const directInsert = await fetch(backend + "/rest/v1/waitlist_entries", {
    method: "POST",
    headers: {
      apikey: anon,
      Authorization: `Bearer ${anon}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(entry(owner)),
  });
  check(
    !directInsert.ok,
    "Direct anonymous table insert cannot bypass collection controls",
  );
  check(
    (await signup(sites[0], owner)).status === 200,
    "Owned synthetic registration accepted",
  );
  const ownerId = sql(
    `select id from public.waitlist_entries where email=${quote(owner)};`,
  );
  const referral = sql(
    `select referral_code from public.waitlist_entries where id=${quote(ownerId)};`,
  );
  const referred = email();
  for (const [i, address] of [
    referred,
    referred,
    ` ${referred.toUpperCase()} `,
  ].entries()) {
    const result = await signup(sites[i % 2], address, referral);
    check(
      result.status === 200 &&
        JSON.stringify(await result.json()) === '{"success":true}',
      "New and normalized duplicate receipts identical without referral disclosure",
    );
  }
  check(
    sql(
      `select count(*) from public.waitlist_entries where email=${quote(referred)};`,
    ) === "1",
    "Normalized duplicate stored once",
  );
  check(
    sql(
      `select referral_count from public.waitlist_entries where id=${quote(ownerId)};`,
    ) === "1",
    "Referral credited exactly once",
  );
  reset("waitlist_register");
  phase = "multi-process shared admission";
  const concurrent = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      signup(sites[i % 2], email(), undefined, {
        spoof: {
          "x-forwarded-for": `192.0.2.${i + 1}`,
          "x-vercel-forwarded-for": `198.51.100.${i + 1}`,
          "x-real-ip": `203.0.113.${i + 1}`,
          "x-subject-hash": randomBytes(32).toString("hex"),
        },
      }),
    ),
  );
  check(
    concurrent.filter((r) => r.status === 200).length === 5,
    "Exactly five successes across independent website processes",
  );
  check(
    concurrent.filter((r) => r.status === 429).length === 7,
    "Forged headers cannot refresh shared unknown identity",
  );
  for (const response of concurrent.filter((r) => r.status === 429))
    retry(response);
  check(
    sql(
      "select accepted||'|'||subject_count from private.website_budgets where operation='waitlist_register';",
    ) === "5|1",
    "No double charge; a single pseudonym and five admissions",
  );
  phase = "independent privacy budgets";
  sql("update private.waitlist_collection_control set enabled=false;");
  const privacyBodies = [];
  for (const address of [owner, email()]) {
    const r = await post(sites[0], "/api/waitlist/privacy", {
      action: "request",
      email: address,
      purpose: "unsubscribe",
    });
    check(
      r.status === 200,
      "Privacy issuance unaffected by exhausted signup or paused collection",
    );
    privacyBodies.push(await r.text());
  }
  check(
    privacyBodies[0] === privacyBodies[1],
    "Existing/absent mailbox receipts are identical",
  );
  const token = await proof(referred, "unsubscribe");
  for (const value of [token, token, randomBytes(32).toString("base64url")]) {
    const r = await post(sites[1], "/api/waitlist/privacy", {
      action: "confirm",
      purpose: "unsubscribe",
      token: value,
    });
    check(
      r.status === 200 && (await r.text()) === privacyBodies[0],
      "Valid, replayed and invalid proof receipts remain neutral",
    );
  }
  check(
    sql(
      `select unsubscribed_at is not null from public.waitlist_entries where email=${quote(referred)};`,
    ) === "t",
    "Unsubscribe applied once while collection paused",
  );
  const expired = await proof(referred, "delete");
  sql(
    `update private.waitlist_mailbox_proofs set created_at=clock_timestamp()-interval '2 hours',expires_at=clock_timestamp()-interval '1 hour' where token_hash=${quote(createHash("sha256").update(expired).digest("hex"))};`,
  );
  check(
    (
      await post(sites[0], "/api/waitlist/privacy", {
        action: "confirm",
        purpose: "delete",
        token: expired,
      })
    ).status === 200,
    "Expired proof stays neutral",
  );
  check(
    sql(
      `select count(*) from public.waitlist_entries where email=${quote(referred)};`,
    ) === "1",
    "Expired proof cannot delete entry",
  );
  sql(
    `delete from private.waitlist_mailbox_proofs where entry_id=(select id from public.waitlist_entries where email=${quote(referred)}) and purpose='delete';`,
  );
  const deletion = await proof(referred, "delete");
  check(
    (
      await post(sites[0], "/api/waitlist/privacy", {
        action: "confirm",
        purpose: "delete",
        token: deletion,
      })
    ).status === 200,
    "Owned valid deletion proof works independently",
  );
  check(
    sql(
      `select count(*) from public.waitlist_entries where email=${quote(referred)};`,
    ) === "0",
    "Only owned proof target deleted",
  );
  check(
    sql(
      `select referral_count from public.waitlist_entries where id=${quote(ownerId)};`,
    ) === "0",
    "Deletion correctly reverses referral credit",
  );
  retry(
    await post(sites[0], "/api/waitlist/privacy", {
      action: "confirm",
      purpose: "delete",
      token: deletion,
    }),
  );
  phase = "limiter outage";
  sql(
    "update private.website_budgets set operation='local-test-unavailable' where operation='admin_login';",
  );
  try {
    const r = await post(
      sites[0],
      "/admin/session",
      { password: adminPassword },
      { form: true },
    );
    check(
      r.status === 503 && !r.headers.has("set-cookie"),
      "Real missing budget fails closed before password session creation",
    );
    check(
      !(await r.text()).includes(adminPassword),
      "Outage HTML contains no password",
    );
  } finally {
    sql(
      "update private.website_budgets set operation='admin_login' where operation='local-test-unavailable';",
    );
  }
  phase = "administrative contracts";
  const login = await post(
    sites[0],
    "/admin/session",
    { password: adminPassword },
    { form: true },
  );
  check(login.status === 303, "Admin login admitted");
  const adminCookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  check(
    login.headers.get("set-cookie")?.includes("HttpOnly"),
    "Admin cookie remains HttpOnly",
  );
  const page = await fetch(sites[0] + "/admin/waitlist", {
    headers: { Cookie: adminCookie },
    redirect: "manual",
  });
  check(
    page.ok && !(await page.text()).includes(owner),
    "Updated dashboard RPC renders masked data",
  );
  const action = {
    entries: [{ id: ownerId, expected_status: "waiting" }],
    target: "priority",
  };
  check(
    (
      await post(sites[1], "/admin/waitlist/status", action, {
        cookie: adminCookie,
      })
    ).status === 200,
    "Updated admin mutation RPC accepts shared subject",
  );
  check(
    sql(
      `select status from public.waitlist_entries where id=${quote(ownerId)};`,
    ) === "priority",
    "Owned administrative status changed atomically",
  );
  phase = "reviewer MFA compatibility";
  const reviewerEmail = `website-reviewer-${run}@example.invalid`,
    password = randomBytes(24).toString("base64url");
  const created = await fetch(backend + "/auth/v1/admin/users", {
    method: "POST",
    headers: {
      apikey: service,
      Authorization: `Bearer ${service}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: reviewerEmail,
      password,
      email_confirm: true,
      app_metadata: { ayalvi_reviewer: true },
    }),
  });
  check(
    created.ok,
    "Create explicitly owned ordinary-role local reviewer without email",
  );
  users.push((await created.json()).id);
  const jar = new Jar();
  sql(
    "update private.website_budgets set operation='local-test-reviewer-unavailable' where operation='reviewer_login';",
  );
  try {
    const blocked = await post(
      sites[0],
      "/admin/verifications/session",
      { email: reviewerEmail, password },
      { form: true },
    );
    check(
      blocked.status === 503 && !blocked.headers.has("set-cookie"),
      "Reviewer admission outage fails before login",
    );
    check(
      sql(
        `select count(*) from auth.sessions where user_id=${quote(users[0])};`,
      ) === "0",
      "No provider Auth session created during limiter outage",
    );
  } finally {
    sql(
      "update private.website_budgets set operation='reviewer_login' where operation='local-test-reviewer-unavailable';",
    );
  }
  const signed = await post(
    sites[0],
    "/admin/verifications/session",
    { email: reviewerEmail, password },
    { form: true },
  );
  check(
    signed.status === 303 && signed.headers.get("location")?.endsWith("/mfa"),
    "Password login remains restricted to MFA",
  );
  jar.accept(signed);
  await review(jar, "review", { action: "list" }, 403);
  const setup = await (
    await review(jar, "mfa/action", { action: "enroll" })
  ).json();
  check(
    typeof setup.secret === "string",
    "Real TOTP enrollment returned protected setup",
  );
  const elevated = await review(jar, "mfa/action", {
    action: "verify",
    code: totp(setup.secret),
  });
  check(
    (await elevated.json()).next === "review",
    "Real AAL2 and active-session RPC authorization succeeded",
  );
  const list = await review(jar, "review", { action: "list" });
  check(
    (await list.json()).reviews.length === 0,
    "Actual updated Edge accepts authorized reviewer on empty owned stack",
  );
  check(
    sql(
      "select accepted from private.website_budgets where operation='reviewer_list';",
    ) === "1",
    "Review business RPC is charged once, with no website precharge",
  );
  sql(
    "update private.website_budgets set accepted=total_limit where operation='reviewer_list';",
  );
  const limited = await review(jar, "review", { action: "list" }, 429);
  retry(limited);
  check(
    !limited.headers.has("set-cookie"),
    "Backend 429 preserves encrypted MFA session",
  );
  await review(jar, "session/refresh", {});
  const loggedOut = await post(
    sites[0],
    "/admin/verifications/logout",
    { context: jar.context() },
    { cookie: jar.header(), form: true },
  );
  check(loggedOut.status === 303, "Logout remains unmetered and available");
  await review(jar, "review", { action: "list" }, 401);
  console.log(
    `PASS: ${checks} genuine isolated local integration assertions; no hosted access or outbound email.`,
  );
} catch (error) {
  console.error(
    `FAIL: ${phase}: ${error instanceof CheckFailure ? error.message : "private diagnostic suppressed"}`,
  );
  process.exitCode = 1;
} finally {
  for (const child of children) child.kill();
  if (emptyStack) {
    try {
      sql("update private.waitlist_collection_control set enabled=false;");
      for (const id of users) {
        const r = await fetch(`${backend}/auth/v1/admin/users/${id}`, {
          method: "DELETE",
          headers: { apikey: service, Authorization: `Bearer ${service}` },
        });
        if (!r.ok) throw Error("Cleanup failed");
      }
      if (emails.length)
        sql(
          `delete from public.waitlist_entries where email in (${emails.map(quote).join(",")});`,
        );
      sql(
        "update private.website_budgets set operation='admin_login' where operation='local-test-unavailable'; update private.website_budgets set operation='reviewer_login' where operation='local-test-reviewer-unavailable'; update private.website_budgets set accepted=0,subject_count=0,subjects='{}',window_start='-infinity';",
      );
      check(
        sql(
          "select (select count(*) from auth.users)||'|'||(select count(*) from auth.sessions)||'|'||(select count(*) from public.waitlist_entries)||'|'||(select count(*) from private.waitlist_mailbox_proofs)||'|'||(select enabled from private.waitlist_collection_control);",
        ) === "0|0|0|0|false",
        "No synthetic users/sessions/entries/proofs left; collection paused",
      );
      console.log(
        "PASS: local synthetic cleanup verified; collection remains paused.",
      );
    } catch {
      console.error(
        "FAIL: local synthetic cleanup needs inspection in dedicated loopback project only",
      );
      process.exitCode = 1;
    }
  }
}
