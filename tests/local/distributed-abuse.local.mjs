// Genuine local Next.js -> PostgreSQL/Auth/Edge checks. No hosted fallback.
// Reuses the existing ignored .tools/reviewer-integration project, port 55421.
// Requires a fresh, empty stack with all 57 backend migrations and functions.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID, createHash, createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, delimiter, join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import ts from "typescript";
import { unlinkSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const project = "ayalvi-website-mfa-local",
  backend = "http://127.0.0.1:55421";
const sites = [3144, 3145, 3146, 3147, 3148].map(
  (port) => `http://localhost:${port}`,
);
const dbClients = [];
const rolePasswords = Object.fromEntries(
  ["ayalvi_web_public", "ayalvi_web_admin", "ayalvi_mail_worker"].map((r) => [
    r,
    randomBytes(32).toString("base64url"),
  ]),
);
const proofKey = randomBytes(32).toString("base64url");
let ca;
const roleURL = (r) =>
  `postgres://${r}:${encodeURIComponent(rolePasswords[r])}@localhost:55422/postgres`;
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
    ) === "57|0|0",
    "Require 57 migrations and no existing users or waitlist data",
  );
  check(
    sql("select enabled from private.waitlist_collection_control;") === "f",
    "Local collection initially paused",
  );
  check(
    sql(
      "select (select count(*) from storage.objects)||'|'||(select count(*) from public.profile_review_submissions)||'|'||(select count(*) from private.waitlist_email_outbox)||'|'||(select enabled from private.waitlist_email_control);",
    ) === "0|0|0|false",
    "No evidence/queued data and delivery disabled",
  );
  emptyStack = true;
  phase = "local TLS certificate setup";
  command(
    join(
      process.env.ProgramFiles ?? "C:/Program Files",
      "Git/usr/bin/openssl.exe",
    ),
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "2",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost,IP:127.0.0.1",
      "-keyout",
      ".tools/reviewer-integration/website-local-key.pem",
      "-out",
      ".tools/reviewer-integration/website-local-cert.pem",
    ],
  );
  for (const kind of ["key", "cert"])
    command("docker", [
      "cp",
      `.tools/reviewer-integration/website-local-${kind}.pem`,
      `supabase_db_${project}:/tmp/website-local-${kind}.pem`,
    ]);
  command("docker", [
    "exec",
    "-u",
    "root",
    `supabase_db_${project}`,
    "chown",
    "postgres:postgres",
    "/tmp/website-local-key.pem",
  ]);
  command("docker", [
    "exec",
    "-u",
    "postgres",
    `supabase_db_${project}`,
    "chmod",
    "600",
    "/tmp/website-local-key.pem",
  ]);
  phase = "local TLS server configuration";
  command(
    "docker",
    [
      "exec",
      "-i",
      `supabase_db_${project}`,
      "psql",
      "-X",
      "-qAt",
      "-U",
      "supabase_admin",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      "-",
    ],
    "alter system set ssl_cert_file='/tmp/website-local-cert.pem'; alter system set ssl_key_file='/tmp/website-local-key.pem'; alter system set ssl='on'; select pg_reload_conf();",
  );
  ca = command("docker", [
    "exec",
    `supabase_db_${project}`,
    "cat",
    "/tmp/website-local-cert.pem",
  ]);
  await delay(1000);
  phase = "local restricted login provisioning";
  for (const [role, password] of Object.entries(rolePasswords))
    sql(`alter role ${role} login password ${quote(password)};`);
  const connection = (r) => {
    const db = postgres(roleURL(r), {
      max: 1,
      prepare: false,
      max_pipeline: 1,
      query_timeout: 10,
      connect_timeout: 5,
      ssl: { rejectUnauthorized: true, ca, servername: "localhost" },
      onnotice: () => {},
    });
    dbClients.push(db);
    return db;
  };
  phase = "genuine SQL permission checks";
  const publicSQL = connection("ayalvi_web_public"),
    adminSQL = connection("ayalvi_web_admin");
  for (const [role, db] of [
    ["ayalvi_web_public", publicSQL],
    ["ayalvi_web_admin", adminSQL],
  ]) {
    check(
      (await db`select session_user as role`)[0].role === role,
      "Actual password-authenticated SQL identity",
    );
    check(
      (await db`select ssl from pg_stat_ssl where pid=pg_backend_pid()`)[0]
        .ssl === true,
      "Certificate-verified local TLS in use",
    );
    const denied = async (text) => {
      try {
        await db.unsafe(text);
      } catch (e) {
        check(e.code === "42501", "Actual permission denied");
        return;
      }
      throw new CheckFailure("Unexpected SQL privilege");
    };
    for (const table of [
      "public.profiles",
      "public.messages",
      "public.waitlist_entries",
      "public.profile_review_submissions",
      "auth.users",
      "storage.objects",
      "private.waitlist_email_outbox",
    ])
      await denied(`select * from ${table} limit 0`);
    for (const target of [
      "postgres",
      "service_role",
      "authenticated",
      "anon",
      "authenticator",
      "supabase_admin",
      "ayalvi_waitlist_writer",
      role === "ayalvi_web_public" ? "ayalvi_web_admin" : "ayalvi_web_public",
    ])
      await denied(`set role ${target}`);
    await denied("select public.reviewer_authorize_session()");
    if (role === "ayalvi_web_public")
      await denied("select website_private.dashboard('{}','a')");
  }
  check(
    sql(
      "select count(*) from pg_auth_members where roleid in (select oid from pg_roles where rolname in ('ayalvi_web_public','ayalvi_web_admin','ayalvi_mail_worker')) and member in (select oid from pg_roles where rolname in ('anon','authenticated','service_role','authenticator'));",
    ) === "0",
    "Browser and API roles cannot assume website identities",
  );
  const { openProof } = await import(
    pathToFileURL(
      join(
        homedir(),
        "Downloads/lovu/lovu/ops/waitlist-email-worker/proofs.ts",
      ),
    )
  );
  // Read-only use of the completed worker, transpiled in memory for Node's strip-only TS loader.
  const workerSource = readFileSync(
    join(homedir(), "Downloads/lovu/lovu/ops/waitlist-email-worker/worker.ts"),
    "utf8",
  );
  const workerCode = ts
    .transpileModule(workerSource, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
    })
    .outputText.replace(
      "'./proofs.ts'",
      JSON.stringify(
        pathToFileURL(
          join(
            homedir(),
            "Downloads/lovu/lovu/ops/waitlist-email-worker/proofs.ts",
          ),
        ).href,
      ),
    );
  const { runBatch, deliveryProfile } = await import(
    "data:text/javascript;base64," + Buffer.from(workerCode).toString("base64")
  );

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
    WEBSITE_PUBLIC_DATABASE_URL: roleURL("ayalvi_web_public"),
    WEBSITE_ADMIN_DATABASE_URL: roleURL("ayalvi_web_admin"),
    WEBSITE_DATABASE_CA_PEM: ca,
    WAITLIST_EMAIL_TOKEN_KEYS_JSON: JSON.stringify({ current: proofKey }),
    WAITLIST_EMAIL_TOKEN_KEY_ID: "current",
    REVIEW_SUPABASE_URL: backend,
    REVIEW_SUPABASE_PUBLISHABLE_KEY: anon,
    REVIEW_SESSION_ENCRYPTION_KEY: randomBytes(32).toString("base64url"),
    ADMIN_DASHBOARD_PASSWORD: adminPassword,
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
          WEBSITE_PUBLIC_DATABASE_URL:
            i === 3
              ? ""
              : i === 4
                ? `postgres://ayalvi_web_public:wrong-synthetic@localhost:55422/postgres`
                : env.WEBSITE_PUBLIC_DATABASE_URL,
          WEBSITE_ADMIN_DATABASE_URL:
            i === 3 ? "" : env.WEBSITE_ADMIN_DATABASE_URL,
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
  check(
    sql(
      `select count(*) from private.waitlist_email_outbox where kind='welcome' and entry_id=(select id from public.waitlist_entries where email=${quote(referred)});`,
    ) === "1",
    "Duplicate/normalized retries enqueue exactly one welcome",
  );
  check(
    sql("select enabled from private.waitlist_email_control;") === "f",
    "Website never enables email delivery",
  );
  const worker = connection("ayalvi_mail_worker"),
    delivered = [];
  const profile = deliveryProfile(
    "Ayalvi <fixture@example.invalid>",
    "https://website.example.invalid",
  );
  const store = {
    maintain: () => worker`select website_private.maintain_mail()`,
    claim: () => worker`select * from website_private.claim_mail(1)`,
    prepare: async (c, p) =>
      (
        await worker`select website_private.prepare_mail(${c.id}::uuid,${c.lease_token}::uuid,${worker.json(p)}) as result`
      )[0].result,
    finish: async (c, r) =>
      (
        await worker`select website_private.finish_mail(${c.id}::uuid,${c.lease_token}::uuid,${r}) as result`
      )[0].result,
  };
  sql("update private.waitlist_email_control set enabled=true;");
  try {
    await runBatch(
      store,
      (mail) => {
        delivered.push(mail);
        return Promise.resolve();
      },
      profile,
      { current: proofKey },
      true,
    );
  } finally {
    sql("update private.waitlist_email_control set enabled=false;");
  }
  check(
    delivered.length === 2,
    "Existing backend worker delivers only owned welcome intents to mocked provider",
  );
  check(
    delivered.find((m) => m.to[0] === owner)?.text.includes("/ref/" + referral),
    "Genuine owned referral link is mailbox-only",
  );
  check(
    !delivered
      .find((m) => m.to[0] === referred)
      ?.text.includes("/ref/" + referral),
    "Referred user never receives referrer's owned code",
  );
  // Rollback after enqueueing undoes both business row and delivery intent.
  await publicSQL
    .begin(async (tx) => {
      await tx`select website_private.submit_waitlist(${tx.json(entry("rollback-" + run + "@example.invalid"))},${createHash("sha256").update(randomUUID()).digest("hex")})`;
      throw new CheckFailure("expected rollback");
    })
    .catch((e) => {
      if (e.message !== "expected rollback") throw e;
    });
  check(
    sql(
      `select count(*) from public.waitlist_entries where email=${quote("rollback-" + run + "@example.invalid")};`,
    ) === "0",
    "Registration and outbox roll back together",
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
  const proof = async (address, purpose) => {
    const response = await post(sites[0], "/api/waitlist/privacy", {
      action: "request",
      email: address,
      purpose,
    });
    check(response.status === 200, "Real website proof intent accepted");
    const job = JSON.parse(
      sql(
        `select row_to_json(o) from private.waitlist_email_outbox o join public.waitlist_entries w on w.id=o.entry_id where w.email=${quote(address)} and o.purpose=${quote(purpose)} and o.state='queued' order by o.created_at desc limit 1;`,
      ),
    );
    check(
      sql(
        `select o.expires_at=p.expires_at from private.waitlist_email_outbox o join private.waitlist_mailbox_proofs p using(token_hash) where o.id=${quote(job.id)};`,
      ) === "t",
      "Outbox preserves exact original proof expiry",
    );
    const raw = await openProof(
      job.token_envelope,
      purpose,
      job.token_hash,
      proofKey,
    );
    check(
      !JSON.stringify(job).includes(raw),
      "Database contains no plaintext proof secret",
    );
    return raw;
  };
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
  reset("mailbox_issue");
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
  phase = "missing credentials and connection failures";
  for (const site of [sites[3], sites[4]]) {
    const r = await signup(site, email());
    check(
      r.status === 503,
      "Missing/invalid restricted credential fails closed",
    );
    check(
      !(await r.text()).match(/password|postgres|constraint|stack|secret/i),
      "Database errors never reach HTTP body",
    );
  }
  phase = "database connection interruption";
  sql(
    "update private.waitlist_collection_control set enabled=true;select pg_terminate_backend(pid) from pg_stat_activity where usename='ayalvi_web_public';",
  );
  reset("waitlist_register");
  const interrupted = await signup(sites[0], owner);
  check(
    [200, 503].includes(interrupted.status),
    "Interrupted connection either recovers or fails generically",
  );
  check(
    !(await interrupted.text()).match(
      /postgres|password|SQLSTATE|stack|secret/i,
    ),
    "Interrupted request exposes no driver detail",
  );
  const recovered = await signup(sites[0], owner);
  check(
    recovered.status === 200,
    "Restricted pool reconnects without broad fallback",
  );
  sql("update private.waitlist_collection_control set enabled=false;");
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
  try {
    await adminSQL.begin(async (tx) => {
      await tx`select website_private.transition(${tx.json(action)},${createHash("sha256").update(randomUUID()).digest("hex")})`;
      throw new CheckFailure("transition rollback");
    });
  } catch (e) {
    if (e.message !== "transition rollback")
      throw new CheckFailure(
        "Direct transition SQLSTATE " +
          (/^[A-Z0-9]{5}$/.test(e.code ?? "") ? e.code : "unavailable"),
      );
  }
  const mutation = await post(sites[1], "/admin/waitlist/status", action, {
    cookie: adminCookie,
  });
  check(
    mutation.status === 200,
    "Admin mutation HTTP " +
      mutation.status +
      "; active admin DB sessions=" +
      sql(
        "select count(*) from pg_stat_activity where usename='ayalvi_web_admin';",
      ),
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
    `PASS: ${checks} genuine restricted website/SQL/Auth assertions, mocked provider only.`,
  );
  if (process.argv.includes("--browser")) {
    phase = "existing browser regression suite";
    for (const child of children) child.kill();
    for (const db of dbClients) await db.end({ timeout: 2 });
    await delay(1000);
    sql(
      `delete from public.waitlist_entries where email in (${emails.map(quote).join(",")});update private.website_budgets set accepted=0,subject_count=0,subjects='{}',window_start='-infinity';update private.waitlist_collection_control set enabled=true;`,
    );
    emails.push("test@example.test");
    sql(
      `select set_config('request.jwt.claim.role','service_role',false);select public.submit_waitlist_private(${quote(JSON.stringify(entry("test@example.test")))}::jsonb,${quote(createHash("sha256").update(randomUUID()).digest("hex"))});`,
    );
    const browser = spawn(
      process.execPath,
      ["scripts/local-validation.mjs", "browser"],
      { env: { ...env }, stdio: "inherit", windowsHide: true },
    );
    children.push(browser);
    const status = await new Promise((resolve) => {
      browser.on("exit", resolve);
      browser.on("error", () => resolve(1));
    });
    check(
      status === 0,
      "Existing browser suite passed using real restricted SQL",
    );
  }
  console.log(
    `PASS: ${checks} genuine isolated local integration assertions; no hosted access or outbound email.`,
  );
} catch (error) {
  console.error(
    `FAIL: ${phase}: ${error instanceof CheckFailure ? error.message : "private diagnostic suppressed"}`,
  );
  process.exitCode = 1;
} finally {
  for (const kind of ["key", "cert"]) {
    try {
      unlinkSync(`.tools/reviewer-integration/website-local-${kind}.pem`);
    } catch {
      /* absent fixture */
    }
  }
  for (const child of children) child.kill();
  for (const db of dbClients) await db.end({ timeout: 2 }).catch(() => {});
  if (emptyStack) {
    try {
      sql(
        "update private.waitlist_collection_control set enabled=false;update private.waitlist_email_control set enabled=false;",
      );
      for (const role of Object.keys(rolePasswords))
        sql(`alter role ${role} nologin password null;`);
      const browserEmails = sql(
        "select email from public.waitlist_entries where email ~ '^synthetic-[0-9]+@example[.]test$';",
      )
        .split("\n")
        .filter(Boolean);
      emails.push(...browserEmails);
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
