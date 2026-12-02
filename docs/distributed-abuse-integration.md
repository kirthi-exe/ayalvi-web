# Website distributed abuse and collection integration

Local implementation, 2 December 2026. Website baseline `fca41f74eb0ef1b5752db2e67fc951b88a9cec2e` on `feature/website-hardening`; backend contract read at `7b6b1da159b3462faa8952c4495728fc0aeebd4a`. The backend repository was read only. Its unrelated CLI marker remains unchanged. No hosted access, deployment, actual email, public collection activation, P-04 operation, scheduler, commit or push occurred. Production and real-user beta remain **NO-GO**.

## Implemented contract

- Registration uses only `submit_waitlist_private(p_entry, p_subject_hash)`. A receipt must be exactly `{"status":"received"}`. New and duplicate requests both receive `{"success":true}`. There is no legacy fallback, membership flag, referral-code lookup or invented code. Referral credit still commits atomically in SQL. No code-dependent signup email is scheduled; the success page hides its referral panel without an owned code. Existing template helpers are retained, not dispatched by registration.
- Registration requires website enablement, approved legal configuration **and** backend collection authorization. Either pause returns a safe 503. The form announces the backend pause and removes registration controls. Default switches and actual environment files are unchanged. Privacy issuance, unsubscribe and deletion use independent gates and quotas, not the collection switch.
- Mailbox issuance/verification and masked admin reads/status writes pass their new `p_subject_hash` argument. Issuance awaits the metered RPC before its neutral receipt, then schedules email only for an internally issued proof. Existing, absent and mailbox-throttled addresses have the same receipt. This is not a constant-time guarantee. Invalid, expired and replayed proofs stay neutral. No token moves into GET/query-string actions.
- Pre-Auth admin/reviewer login, MFA status/enroll/verify and session refresh consume exactly one admission from `website_consume_budget`. Failed passwords/MFA attempts consume admission too. Missing configuration, malformed decisions and limiter outages fail closed before Auth work. Native login forms receive safe HTML 429/503 responses; invalid credentials retain generic redirects. Logout/cookie clearing are unmetered.
- Business registration/proof/admin RPCs and privileged reviewer Edge operations already meter their work in SQL; the website does not precharge them again. SQL errors roll back business quotas with the transaction; successful work commits both. Separate coarse process-local parsing guards remain above authoritative shared limits, never as an outage fallback.
- Only Vercel's platform-overwritten `x-vercel-forwarded-for` is trusted when `VERCEL=1`. A single valid canonical IP is required. Generic forwarding headers, caller hashes, malformed lists and zone identifiers cannot select a fresh identity. Off that platform all clients share conservative `unknown` attribution. Domain, operation, UTC 15-minute window and canonical identity enter HMAC-SHA256; only a 64-hex pseudonym reaches SQL. Raw IPs/emails are not retained by this adapter.
- Valid 429 responses preserve bounded numeric `Retry-After` (1–900 seconds), no-store and neutral messages. Client backoff blocks repeat submissions. Throttling does not clear MFA sessions or automatically retry a decision. After uncertain finalization, Refresh waits and rechecks that exact submission before allowing another decision, without automatically loading another item. Existing 401/403 invalidation, encrypted sessions, context/CSRF checks, active-session authorization and provider JWT boundaries remain intact.

## Configuration

New required **server-only** variable: `WEBSITE_RATE_LIMIT_HMAC_KEY`, an independent random 32-byte secret in canonical base64url form (43 characters). Share it across instances of one environment; separate environments and session-encryption keys. It is a pseudonymization secret, not an authentication credential. Provision through approved secret management, never source/chat/logs. Missing or invalid values fail closed. Do not manually set `VERCEL=1` outside the trusted platform.

Existing variables retain their purposes:

- `SUPABASE_URL`, `SUPABASE_SECRET_KEY`: private RPC/admission project. The key stays in the separate server adapter, never the reviewer JWT client or browser.
- `REVIEW_SUPABASE_URL`, `REVIEW_SUPABASE_PUBLISHABLE_KEY`, `REVIEW_SESSION_ENCRYPTION_KEY`: reviewer Auth/Edge/session configuration. Public/anon reviewer key only; no service key substitution.
- `ADMIN_DASHBOARD_PASSWORD`: existing internal shared-password gate.
- `WAITLIST_COLLECTION_ENABLED=false`, `AYALVI_LEGAL_INFORMATION_JSON`: independent website/legal collection gates, unchanged.
- `WAITLIST_PRIVACY_EMAIL_ENABLED`, `RESEND_API_KEY`, `WAITLIST_FROM_EMAIL`, `NEXT_PUBLIC_SITE_URL`: existing separately approved mailbox-delivery configuration. No new public variable. Registration no longer dispatches the old code-dependent email.

Check project mapping explicitly before rollout: the waitlist/admission project must have the relevant SQL; the reviewer project must have its reviewer SQL/Edge dependencies. Do not copy privileged credentials across projects to hide a mismatch.

## Validation

All commands used the verified Node 26.13.1 binary. `scripts/local-validation.mjs` blanks actual project environment variable values and supplies synthetic configuration; Next's `.env` banner is not evidence of secret inheritance. Dependencies and lockfile are unchanged.

- Unit/component/static suite: **294 passed, 30 files**, zero failures/skips. Authentication denial/outage tests prove no Auth dispatch or valid-session clearing; HMAC/canonicalization, malformed decisions, safe 429 mapping, browser backoff and uncertain-decision rechecks are covered.
- Genuine isolated local integration: **91 assertions passed**, plus explicit cleanup verification. Two independent production Next processes shared one SQL budget: 12 concurrent, differently spoofed requests yielded exactly 5 accepted and 7 HTTP 429, with one subject and five SQL charges. A third website process tested the website pause independently of the backend pause.
- Genuine checks also covered the current anonymous RPC/table bypass denial, legacy denial, normalized duplicates, referral credit/reversal, privacy budgets while signup was exhausted/paused, valid/replayed/invalid/expired proofs, proof-based deletion, real missing-budget failures, no reviewer Auth session during admission outage, masked admin RPCs/status updates, actual Auth/TOTP/AAL2/Edge authorization, safe backend throttling, refresh and revoked-session rejection.
- The existing website-owned local project on loopback 55421 was verified at **55 migrations, zero Auth users and zero waitlist entries before fixtures**. No other Docker project was used. Cleanup independently confirmed zero users, sessions, entries and proofs, and collection paused. Test SMTP/provider credentials were not configured; no actual email was sent.
- Browser checks use loopback RPC/Auth fixtures, not a hosted provider. They cover real Next routes, desktop/mobile retry and pause states, accessibility, masking, session journeys and existing responsive behavior. They do **not** establish hosted header provenance, global provider configuration or email delivery. Results and final static checks are recorded below after completion.
- Reused backend evidence: 112 SQL assertions, 95 genuine REST checks and 5 focused Edge tests from the backend handover. Those backend suites were not repeated and no backend file was changed.

Reproduction: `node scripts/local-validation.mjs test`; `node tests/local/distributed-abuse.local.mjs` (requires the existing empty local project with a read-only copy of backend migrations/functions running); `node scripts/local-validation.mjs browser`; `npm run lint`; `npm run typecheck`; `node scripts/local-validation.mjs build`; `npm run format:check`; `npm run scan:security`; `git diff --check`. The genuine script aborts on nonempty fixtures/wrong project and has no remote fallback. **Do not run it against staging.**

## Remaining boundaries and coordinated rollout

**W-03 is not fully resolved.** The non-login SQL writer narrows the registration definer's privileges, but the website's service credential still has unrelated project authority. Shared admin authorization is enforced by the website, not independently per human in SQL. Shared quotas and HMACs do not contain a compromised server key.

Practical future architecture: use a restricted PostgreSQL login through the existing Supabase pooler, with EXECUTE only on audited website-specific functions and no service-role membership, broad table rights or unrelated function grants. Backend function authorization must explicitly support that actual SQL role; current service-role checks cannot simply be relabeled. Remove the broad project secret from the website only after this path is proven. The boundary would be database grants/role identity, not a public JWT claim. Costs are backend contract work, a server-side database driver, pooled connection limits/timeouts, credential rotation and operational ownership; no new rate-limit provider or custom JWT infrastructure is needed. This is a recommendation, not implemented isolation.

**W-04 retention limitation:** 17 fixed SQL operation rows, at most 1024 pseudonyms/128 KiB JSON per row. Windows expire logically after 15 minutes; an idle row's old hashes can remain physically until the next operation request, potentially indefinitely. Rotating HMAC inputs and bounded size do not constitute strict deletion TTL. No scheduler/provider was introduced. A backend retention decision and approved enforcement mechanism remain a release prerequisite if strict physical TTL is required.

**W-05 and rollout:** last reported hosted baseline is 52, not rechecked here. With containment preserved and separate authorization, verify staging identity/history/drift, grants/ownership permissions, project mapping and approved configuration, then apply these backend migrations in order without historical edits:

1. `20261130000100_require_reviewer_mfa_active_session.sql`
2. `20261202000100_bound_synthetic_reviewer_authorization.sql`
3. `20261202000200_protect_website_collection_and_budgets.sql`

That produces prospective 55/55. Deploy only the updated backend `review-profile-verification` Edge Function after its SQL dependencies, preserving its reviewed JWT gateway boundary. Coordinate the new website admin/private adapters (legacy registration/admin signatures are denied/removed); add the new HMAC secret, then deploy the website under existing containment. `vercel.json` automatic deployment remains disabled and unchanged. No commands in this document authorize hosted execution or collection activation.

Next staging validation must use explicitly owned synthetic accounts/submissions, preserve existing accounts and bounded authorization deadlines/revocation, and avoid unrelated evidence, unfiltered queue calls or global cleanup retries. Obtain MFA cookies through the HTTP session/MFA flow without entering the auto-loading reviewer queue; validate exact owned submission IDs only. Local empty-queue checks here are not permission to repeat global queue operations on staging. Hosted full-console compatibility/isolation remains an explicit limitation; no run-isolation infrastructure was added.

On failure, retain firewall containment and collection pauses, preserve privacy/unsubscribe routes and coordinate a reviewed forward fix. Do not restore legacy grants, weaken MFA/session checks, edit migration history or use migration repair as rollback. New website code intentionally fails closed without the new backend interfaces. The previous legal/operational release gates, provider/header/runtime verification, reliable email delivery/retry, broad credential isolation and ESLint support gap remain open. This task does not establish legal approval or durable mailbox delivery; separately approved provider checks are still required. Production and real-user beta remain **NO-GO**.

## Exact changed files

47 files: 39 modified and 8 new. No dependency manifest, lockfile, backend file, actual environment file or containment configuration changed.

```text
.env.example
app/admin/session/route.ts
app/admin/verifications/mfa/action/route.ts
app/admin/verifications/review/route.ts
app/admin/verifications/session/refresh/route.ts
app/admin/verifications/session/route.ts
app/admin/waitlist/page.tsx
app/admin/waitlist/status/route.ts
app/api/waitlist/privacy/route.ts
app/api/waitlist/route.ts
app/waitlist/privacy/page.tsx
components/admin/entry-controls.tsx
components/reviewer/console.tsx
components/reviewer/session-client.ts
components/waitlist/form.tsx
docs/distributed-abuse-integration.md
lib/admin/data.ts
lib/admin/mutations.ts
lib/admin/rate-limit.ts
lib/reviewer/failure.ts
lib/reviewer/responses.ts
lib/security/budget.ts
lib/security/form-failure.ts
lib/security/retry.ts
lib/supabase/waitlist-privacy.ts
lib/supabase/waitlist.ts
lib/validation/abuse.ts
playwright.config.ts
scripts/local-validation.mjs
scripts/scan-security.mjs
tests/admin-routes.test.ts
tests/distributed-budget-ui.test.tsx
tests/distributed-budget.test.ts
tests/e2e/distributed-budget.spec.ts
tests/email.test.ts
tests/invite-route.test.ts
tests/local/distributed-abuse.local.mjs
tests/referral-adapter.test.ts
tests/reviewer-login-diagnostics.test.ts
tests/reviewer-security.test.ts
tests/reviewer-ui.test.tsx
tests/security.test.ts
tests/setup.ts
tests/support/admin-rpc-server.mjs
tests/waitlist-abuse.test.ts
tests/waitlist-privacy.test.ts
tests/waitlist.test.ts
```

## Final validation

- Browser: 36 passed, 2 existing mobile skips, zero failures. All assertions completed; Windows sandbox teardown required targeted termination of only the three verified test server process trees. No product or test infrastructure change was needed.
- ESLint: passed, zero warnings. Two narrowly documented purity suppressions cover Date.now inside an asynchronous click handler, not render-time calls.
- TypeScript: passed.
- Production build and formatter: passed. Final admin component recheck after the lint-only handler clarification: 5/5 passed.
- Secret/client-bundle scan: 174 source files and 25 generated browser assets, zero findings. No actual values were printed. Git whitespace: passed.
- The isolated website Supabase stack was stopped after cleanup; unrelated local stacks were preserved.
