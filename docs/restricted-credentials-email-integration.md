# Website restricted SQL and transactional email integration

Local implementation only. Production and real-user beta remain **NO-GO**.
Backend checkpoint `6a2df9e061117237b47aff64c71e21a20fee6ed6` is read only.
This supersedes the broad-key/direct-email configuration in earlier website notes.

## Runtime contract

Public adapters call only `website_private.submit_waitlist(jsonb,text)`,
`request_proof(jsonb,text)` and `consume_proof(text,text,text)` as
`ayalvi_web_public`. Admin dashboard/status and login/MFA/refresh admission use
`ayalvi_web_admin` through `dashboard(jsonb,text)`, `transition(jsonb,text)` and
`admit(text,text)`. All queries are parameterized; no generic HTTP SQL endpoint.
Admin password/session/CSRF guards run before data access. Reviewer Auth/Edge
continue using the public reviewer key and end-user JWT with existing MFA,
active-session authorization, encrypted cookies, revocation and cross-tab gates.

Both SQL identities have no application table privileges. Local tests verify real
password authentication, denied unrelated reads and role assumption, and public
identity denial of admin functions. No website runtime operation requires
SUPABASE_SECRET_KEY or the former SUPABASE_URL. The provider SDK and direct
confirmation/privacy senders are removed. No worker credential belongs here.

Connections require CA and hostname verification, no URL query overrides, correct
role username, explicit password and postgres database. Global warm-runtime pools
share a maximum of one connection per role across Next module graphs. Settings:
prepare false, max_pipeline 1, query timeout 10s, connect 5s, idle 10s, lifetime 300s.
The cross-module cache fixed a genuine admin HTTP failure under the role limit.
[Postgres.js documents transaction pooling and verified TLS](https://github.com/porsager/postgres).
Role limits do not cap all pooler client sockets; validate serverless concurrency.
Both identities are configured in this deployment: this is SQL capability
separation, not isolation from arbitrary code execution in a shared runtime.

Registration receipts stay `{success:true}` without code, insertion/duplicate or
membership flags. The backend trigger enqueues one welcome in the insert
transaction; duplicates enqueue nothing. Existing worker resolves the real owned
code and sends `/ref/CODE` only to the mailbox. No public email-to-code lookup or
website resend fallback. Existing referrals/UTM handling is unchanged.

Proof requests generate 32 random bytes, SHA-256 hash and AES-256-GCM envelope
`v1.<12-byte-IV-base64url>.<59-byte-ciphertext-and-tag-base64url>`.
AAD: `ayalvi-mail-proof:v1:<purpose>:<hash>`. SQL JSON contains exactly email,
purpose, token_hash, token_envelope, key_id. No raw proof enters SQL or HTTP reply.
Keyring: 1..3 canonical 32-byte base64url keys, IDs 1..32 safe ASCII characters;
active ID must exist. Preserve prior keys until outstanding proofs expire.
Original 30-minute expiry, purpose and single-use enforcement remain in SQL.
Explicit confirmation POST hashes the scrubbed fragment token; GET never mutates.
Receipts say only that eligible delivery may be queued, never that email was sent.
Collection pause does not block independent mailbox budgets or confirmations.

SQLSTATE PGRST is parsed only for bounded rate_limited JSON and integer retry
1..900; PT503 maps to paused; other errors are generic unavailable. Expected
status conflicts remain neutral 409. No raw driver message/detail/query is logged
or returned. Database outages/missing credentials never use a broad-key fallback.

## Server environment (names only)

Required SQL/admission: WEBSITE_PUBLIC_DATABASE_URL, WEBSITE_ADMIN_DATABASE_URL,
WEBSITE_DATABASE_CA_PEM, WEBSITE_RATE_LIMIT_HMAC_KEY.

Proof enqueueing: WAITLIST_EMAIL_TOKEN_KEYS_JSON, WAITLIST_EMAIL_TOKEN_KEY_ID.
Existing gates: WAITLIST_COLLECTION_ENABLED, AYALVI_LEGAL_INFORMATION_JSON,
WAITLIST_PRIVACY_EMAIL_ENABLED. Both switches remain off by default.

Existing auth: ADMIN_DASHBOARD_PASSWORD, REVIEW_SUPABASE_URL,
REVIEW_SUPABASE_PUBLISHABLE_KEY, REVIEW_SESSION_ENCRYPTION_KEY.
Public site/optional contact/social/analytics variables remain in .env.example.

Remove obsolete SUPABASE_URL, SUPABASE_SECRET_KEY, RESEND_API_KEY and
WAITLIST_FROM_EMAIL from the website deployment only in the separately approved
cutover. Local credential files were preserved. Do not add
WAITLIST_EMAIL_WORKER_DATABASE_URL or worker activation/provider credentials.

## Local validation and rollout

Use the existing `.tools/reviewer-integration` project, not a new project. Copy
reviewed backend migrations/functions read only. Its API/DB are loopback
55421/55422. Run the existing `tests/local/distributed-abuse.local.mjs --browser`
after a closed production build. It refuses a nonempty/wrong stack, creates only
owned synthetic fixtures and temporary logins, verifies local TLS with an ephemeral
certificate, and loads the existing backend worker read only with mocked delivery.
Git's installed OpenSSL executable is used only for this local certificate.
The browser fixture now uses real SQL rather than simulated waitlist RPCs;
reviewer browser Auth is simulated separately from genuine local Auth/MFA checks.
No backend tests are rerun. Cleanup disables SQL roles, removes passwords, deletes
owned rows/users and temporary host key/cert files, and disables collection/email.
The real 30-day chart exposed a keyboard-scroll failure; adding tabindex and an
accessible name fixed it without changing layout.

Hosted Supavisor login/session_user preservation, actual pool capacity, certificate
chain/hostname and password rotation remain **NOT TESTED**. Local evidence is direct
PostgreSQL, not hosted transaction-pooler validation. Staging's 52 baseline is the
last reported value, not rechecked here.

Later authorized order: identify staging and check drift/history; apply existing
pending 20261130000100, 20261202000100, 20261202000200, then
20261202000300_isolate_website_database_roles.sql and
20261202000400_add_waitlist_email_outbox.sql (57 total); provision distinct role
passwords securely; verify pooler identity/TLS/denials; configure backend worker
**disabled**; configure restricted website secrets and proof keyring; deploy and
validate owned synthetic staging flows; remove broad/provider keys and old warm
instances. No historical migration edits/repair. Retain Vercel containment.

Rotation requires replacing credentials, draining warm pools and terminating only
affected old DB sessions; changing password or NOLOGIN alone does not revoke live
connections. On trouble keep registration/dispatch paused, preserve rights request
and confirmation routes, and never restore broad fallback or duplicate senders.

Sender domain/provider configuration and an approved existing execution cadence
remain deferred. Worker delivery needs separate runtime and SQL activation;
provider acceptance is not inbox delivery or exactly-once proof. Monitor only
aggregate queue states, retry exhaustion, ambiguity and fixed failure categories.
Budget pruning runs only when maintenance is invoked; no current TTL/cadence is
promised. Seven-day terminal retention is provisional technical policy, not legal
approval. Legal/retention approval remains a release gate.

## Dependency remediation checkpoint

Current advisory: [GHSA-ghv9-86vm-4v8m / CVE-2026-137199](https://github.com/advisories/GHSA-ghv9-86vm-4v8m),
critical. Affected v7 range is >=7.0.0 <7.1.0; this lockfile resolved 7.0.6 only
through ayalvi-web -> eslint@9.39.5 (dev) -> cross-spawn. Production-only npm
resolution contains no standalone cross-spawn package. The issue concerns
untrusted batch arguments on Windows; no website HTTP exploit was demonstrated.

Updated only that lockfile entry to 7.1.2 within ESLint's existing ^7.0.6 range.
This includes the 7.1.0 security fix and its subsequent Windows PATH compatibility
correction. No manifest version changes, override, suppression or major upgrade.
Current full and production-only registry audits: zero advisories. Eleven focused Windows checks pass
for sync/async batch forwarding, PATH resolution, quotes/metacharacters, variable
expansion protection and newline rejection. Full lint rerun verifies the sole
consumer. Previous integration/build/browser results below remain applicable;
the comprehensive suites were not repeated for this dev-only dependency change.
The existing deprecated ESLint 9 release remains a separate tooling-support
follow-up, requiring a coordinated compatible migration.

**Remaining vendored-code release gate:** next@16.4.6 (production dependency)
contains an unversioned dist/compiled/cross-spawn copy, outside npm's audited
standalone graph. Its SHA-256 is
d491d28d390ba0da47cdf9b376f4adf1f1e1bec32ca2c201cbc2bfd6ea3119ce.
The upstream cross-spawn version cannot be established from its package metadata.
Local harmless Windows probes show quoted metacharacter forwarding failure and
unexpected environment-variable expansion; patched standalone 7.1.2 passes the
same checks. Located consumers are Next CLI, upgrade, install and TypeScript
maintenance helpers, not an identified website HTTP path. This is production
package content with Windows tooling exposure, not a demonstrated Vercel/Linux
request exploit. [Stable Next 16.5.0 still vendors the legacy implementation](https://raw.githubusercontent.com/vercel/next.js/v16.5.0/packages/next/src/compiled/cross-spawn/index.js);
no newer 16.4 patch is published. A normal supported update does not close this
gap. Do not replace this with an override, node_modules edit or experimental
upgrade. Require an upstream-supported release rebuilding the vendored code and
focused Windows revalidation. Audit zero does not mean this gate is resolved.

No hosted operations, provisioning, worker activation, deployment, real email,
paid service or P-04 access occurred. Git checkpoint requires separate authorization.

## Final validation

- Affected unit/component/security tests: 236 passed in 24 files, zero failures.
- Genuine local scenario: 151 core assertions, plus browser completion and verified
  synthetic cleanup. The runner reports 152 before its final cleanup assertion.
- Existing browser suite: 36 passed, 2 existing mobile skips, zero failures.
- Typecheck, production build, lint, full formatter check and git diff --check passed.
- Sensitive-data scan: 173 source files and 25 browser assets, zero findings.
- Manifest/lockfile agreement verified; postgres pinned to 4.2.0; Resend SDK removed.
- Backend checkpoint and protected-file hashes remain unchanged; no backend edits.
