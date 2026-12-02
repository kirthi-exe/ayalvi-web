# Reviewer MFA website integration

Local implementation, 2 December 2026. Website baseline `e5ecd69825b73d5f98c85ebfd53ca649c7894a59`; backend contract read at `ce0ba48458802dd24ad35c19e23d8cb1e7f79808`. No backend repository edits, hosted access, deployment, real enrollment, email, commit or push. Production and real-user beta remain **NO-GO**. The dated website hardening report remains historical evidence, not a claim that these changes are deployed.

## Implemented contract

- Password login checks current reviewer app metadata and verified JWT identity. AAL1 receives a restricted ten-minute session and `/admin/verifications/mfa`, never queue/media access.
- Supported Supabase TOTP enrollment, private QR/setup key, challenge/verify, existing verified factors, and interrupted setup. Only owned unverified TOTP factors are replaced on restart. No recovery code, role assignment or MFA bypass exists. QR/key/code stay in component memory and clear on hide; code entry remains usable after switching to an authenticator app. Genuine provider SVGs exceeded 400 KiB locally; the bounded QR limit is 1 MiB.
- Both page rendering and review POSTs verify current identity/role/AAL2 and call `reviewer_authorize_session()` with the real end-user JWT. Edge receives the same JWT. No service credential is used for reviewer authentication, and no table grant/RLS/backend interface is changed.
- Closed 401/403/503 codes map to sign-in, MFA, access-denied or retry states. Raw provider details are discarded. Auth outages fail closed without being mislabeled as invalid credentials. Login logs retain category-only diagnostics.
- `REVIEW_SESSION_ENCRYPTION_KEY` is a new required independent server secret: 32 random bytes, base64url encoded (43 characters). Existing server-only `REVIEW_SUPABASE_URL` and `REVIEW_SUPABASE_PUBLISHABLE_KEY` remain required; the latter must be publishable/anon, never service-role. No `NEXT_PUBLIC_*` credential was added. Provision the new key through approved secret management; never paste it into chat or logs. Keep it consistent across instances of one environment and separate across environments. Rotation invalidates portal cookies, not provider sessions.
- HttpOnly, production Secure, SameSite Strict, path-restricted cookies hold a random selector and AES-256-GCM encrypted, versioned token envelopes. No JWT/refresh token reaches HTML, browser JS, browser storage, URLs or tab messages. Old plaintext cookies are rejected. A verified session has an eight-hour absolute limit from login; refresh does not extend it. Backend independently enforces its Auth-session ceiling.
- Refresh is an explicit same-origin POST with atomic access/refresh cookie replacement. Web Locks serialize cooperative browser tabs; a per-tab queue is the fallback. Bounded server single-flight coalesces requests in one instance. Across instances, supported Auth refresh reuse semantics still apply; this is **not a distributed mutex**. Validate the target's reuse interval/active-parent behavior before rollout. Versioned envelopes prevent older generations overwriting newer ones, but unlucky provider rotation races can still force a safe re-login.
- A non-secret context digest binds every MFA/review/refresh/logout request to its current login. Stale forms cannot act as a replacement account. Old refresh/clear responses never change the new selector or remove a newer envelope. Logout and account switching attempt actual local Auth-session revocation; unconfirmed revocation produces a warning while bound local cookies are cleared. No claim that cookie deletion revokes the provider is made.
- Fixed, identity-free tab events clear review state. Generation checks discard late responses; queue details, reasons, dialogs and media clear on hide/pagehide/access loss. Focus and a 60-second visible-tab check reauthorize without fetching evidence. Media expires conservatively from request dispatch, capped at 300 seconds. Already-issued URLs remain usable until their own expiry; downloaded copies cannot be revoked.

## Validation and boundaries

Use Node 26.13.1. `scripts/local-validation.mjs` overrides all project environment file names with empty/synthetic values before launching tests/build/browser servers. Next's normal “Environments: .env” banner does not mean local secrets were used. Dependency manifests/lockfile, waitlist containment and `vercel.json` automatic deployment restrictions are unchanged.

Final validation (local synthetic configuration):

| Check                                             | Result                                                                              |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Full unit/component/static suite                  | 265 passed, 28 files, zero failed or skipped, using bounded workers                 |
| Full browser suite                                | 32 passed, 2 existing mobile skips; final affected reviewer recheck 4/4 passed      |
| Genuine local integration                         | 92 main assertions passed; synthetic accounts deleted; SQL confirmed zero leftovers |
| ESLint / TypeScript / production build / Prettier | Passed; lint zero warnings                                                          |
| Secret/client scan                                | 166 source files and 25 generated browser assets, zero findings                     |
| Git whitespace                                    | git diff --check passed                                                             |

Commands: node scripts/local-validation.mjs test --maxWorkers=2; node scripts/local-validation.mjs browser; node tests/local/reviewer-mfa.local.mjs; npm run lint; npm run typecheck; node scripts/local-validation.mjs build; npm run format:check; npm run scan:security; git diff --check. Package entry points were invoked directly with the verified Node binary for lint/typecheck/formatter. The first unbounded full test run had one unrelated legal-check subprocess timeout (256 passed, 1 timeout); the bounded full rerun passed without changing that test. Earlier simulated-test and genuine-provider contract failures were fixed; no unresolved failed assertion remains. The final two-line provider-logout correction was followed by the full unit suite, build, lint/typecheck and affected browser recheck. Existing browser skips are duplicate mobile runs of desktop-covered waitlist/viewport cases, not reviewer coverage gaps.

The isolated validation stack was stopped with --no-backup after account cleanup; no other project was stopped.

Mocked coverage: SDK/Auth failure branches, AAL1 and nonreviewer AAL2 denial, direct API bypass, safe error mapping, encrypted cookies, deadlines, tampering, old/new generations, concurrent refresh, outage recovery, logout failure, account switching, stale async completions, tab invalidation, interrupted enrollment, labels/focus, QR bounds and media expiry. Browser tests use explicitly simulated Auth/MFA/Edge responses and harmless media; no MFA screenshot/trace is retained.

Genuine local coverage: dedicated website-owned Supabase project `ayalvi-website-mfa-local`, API port 55421, database 55422, inspector 8283; 53 copied backend migrations and copied functions, no backend credentials/config copied. Real password login, TOTP enrollment/restart/challenge/current and expired-code handling, backend AAL2 authorization, real Edge empty queue, concurrent real refresh, actual browser shell/logout, current role removal, nonreviewer denial, existing factor reuse, context isolation and old-JWT rejection. Synthetic accounts are deleted in `finally`; no evidence is created or accessed. The forced near-expiry cookie hint is a test-clock fixture, not a claim that an hour elapsed. Already-completed backend SQL/storage/finalization/five-minute expiry suites were not repeated.

Reproduction requires a separately prepared isolated CLI project at `.tools/reviewer-integration`, with that exact project ID/ports, TOTP enabled and copies of the reviewed backend migrations/functions. Never copy `.env` or link a hosted project. Run its local stack and `supabase functions serve --workdir .tools/reviewer-integration`, then `node tests/local/reviewer-mfa.local.mjs` against a synthetic website build. The script checks fixed loopback URLs/local Docker context, reads generated local keys in memory, starts/stops its own website on 3140 and deletes only its generated accounts. Its output contains assertion labels/categories, never provider bodies or secrets. Stop only this isolated stack afterward; do not stop other local projects.

## Coordinated staging rollout, under separate authorization

1. Confirm the target is an isolated staging project with no real users/evidence/email. Review pending migrations, rollback ownership, provider versions, gateway settings, TOTP availability and refresh reuse configuration. Keep reviewer access closed with existing deployment access controls. Keep automatic Git deployment disabled, public collection closed and privacy/unsubscribe controls unchanged. Establish approved recovery ownership and shared abuse protection first. No new paid service is assumed.
2. Make this compatible website artifact available in a protected staging preview before enforcement is enabled. Set the three `REVIEW_*` variables through staging secret management; never point it at production. Old sessions must reauthenticate. If provisioning is incomplete, keep the portal closed; there is no AAL1 fallback.
3. From the **backend** checkout, after independently confirming the linked target, inspect `supabase migration list --linked` and `supabase db push --linked --dry-run`. Proceed with `supabase db push --linked` only when the reviewed inventory is exactly the intended pending migration `20261130000100_require_reviewer_mfa_active_session.sql` (and any separately approved dependencies). Do not edit deployed migrations or use migration repair.
4. Deploy only `supabase functions deploy review-profile-verification --project-ref <STAGING_PROJECT_REF>`. Its entry point includes the reviewed handler/authorization modules. Preserve reviewed gateway JWT verification settings; do not silently add a bypass flag. Confirm gateway support for the target's actual end-user JWTs. No additional function, scheduler or P-04 operation is needed for this website integration.
5. Activate the prepared compatible website only in the protected staging target (a manual `vercel deploy --target=preview` after confirming the linked website project and preview variables). Never use `--prod`. If step 2 already made that artifact active, do not redeploy unnecessarily. Keep access closed until migration, Edge and website are all compatible; an old password-only portal must never be the sole available UI with enforcement enabled.
6. Use synthetic staging accounts only: enroll and verify TOTP; test AAL1/direct RPC/nonreviewer denial, AAL2 queue/get/decisions, refresh across tabs/instances, role removal, logout and old-JWT replay, missing/invalid sessions, outage recovery, account switching and late-response isolation. Use only separately authorized synthetic evidence. Verify already-issued URL survival versus actual 300-second expiry and finalize-first durable cleanup. Inspect no real media and send no email.
7. Revoke synthetic sessions, remove only synthetic accounts/evidence using existing approved lifecycle tools, close the staging reviewer entry point, and confirm website/backend shutdown independently. Record outcomes without tokens, codes, QR data or personal identifiers. Public launch remains prohibited pending all release gates.

### Rollback and containment

Stop reviewer access first. Remove the staging portal encryption key/reviewer config and redeploy its closed configuration, or use the already-established protected-deployment access controls. Independently revoke affected synthetic Auth sessions and, if necessary under backend authorization, deny the reviewer RPC entry points/disable reviewer roles. Leave waitlist privacy requests and unsubscribe available. Existing media URLs may survive to expiry; do not destroy pending evidence to revoke access.

Prefer rollback to a previously validated **MFA-compatible** website artifact while retaining backend enforcement. There is no safe downgrade to AAL1/service-role reviewer RPCs. If no compatible artifact exists, leave the portal closed and prepare a reviewed forward fix; do not undo the deployed migration, restore old grants, or use migration repair. Preserve cleanup queue/snapshot data and retry semantics. An encryption-key rotation alone does not revoke Auth sessions. This is a prepared procedure, not an executed hosted action.

## Operator enrollment and recovery

After a separately authorized rollout, an authorized operator confirms a current reviewer role through trusted Auth administration, signs in through the protected portal, scans the private QR (or enters its key) into a supported authenticator, and enters a current six-digit code. Never screenshot/share setup details, retain them in tickets or paste them into logs. Existing verified factors must be challenged, not replaced from password-only access. Refresh or restart an abandoned setup if necessary; an expired restricted session requires fresh login.

Lost authenticator: stop reviewer work. A separately appointed, identity-checking recovery operator must use supported Supabase administration to revoke sessions and remove/reset the lost factor, then arrange supervised fresh password/MFA sign-in and verify old-session rejection. Password/email possession alone is insufficient. There is no portal recovery bypass, fabricated recovery code or assumed staffed support service. Until recovery ownership and identity checks are approved and tested with synthetic accounts, recovery stays unavailable.

## Remaining release gates

- Hosted migration/Edge/gateway/website compatibility, actual versions, secret provisioning and Auth settings remain unverified and unmodified.
- Platform-wide rate limits for password, TOTP enrollment/verification, refresh and reviewer actions remain required. Current bounded in-memory limits reset across instances/restarts; Auth/provider limits do not establish a shared website budget. No distributed service was added.
- Multi-instance refresh races, target-browser Web Locks fallback and provider-failure recovery require protected staging validation. Local tests establish one website instance, not provider-wide guarantees.
- Recovery ownership, operator training, independent shutdown/revocation, target access controls and provider log/redaction/retention procedures need approval. No real operator was enrolled.
- The prior hardening report's legal/privacy, hosting/runtime/plan, ESLint support, waitlist direct-backend bypass protection and durable email delivery/retry gates remain open. This task does not reopen public collection or resolve unrelated release blockers.

## Exact website file inventory

34 files (20 modified, 14 new), all uncommitted:

- `.env.example`
- `app/admin/verifications/login/page.tsx`
- `app/admin/verifications/logout/route.ts`
- `app/admin/verifications/mfa/action/route.ts`
- `app/admin/verifications/mfa/page.tsx`
- `app/admin/verifications/page.tsx`
- `app/admin/verifications/review/route.ts`
- `app/admin/verifications/session/refresh/route.ts`
- `app/admin/verifications/session/route.ts`
- `app/globals.css`
- `components/reviewer/console.tsx`
- `components/reviewer/mfa.tsx`
- `components/reviewer/session-boundary.tsx`
- `components/reviewer/session-client.ts`
- `components/reviewer/session-gate.tsx`
- `docs/reviewer-mfa-integration.md`
- `lib/reviewer/auth.ts`
- `lib/reviewer/client.ts`
- `lib/reviewer/edge.ts`
- `lib/reviewer/failure.ts`
- `lib/reviewer/refresh.ts`
- `lib/reviewer/responses.ts`
- `lib/reviewer/session.ts`
- `scripts/local-validation.mjs`
- `scripts/scan-security.mjs`
- `tests/e2e/reviewer.spec.ts`
- `tests/local/reviewer-mfa.local.mjs`
- `tests/reviewer-login-diagnostics.test.ts`
- `tests/reviewer-mfa-ui.test.tsx`
- `tests/reviewer-security.test.ts`
- `tests/reviewer-session-gate.test.tsx`
- `tests/reviewer-ui.test.tsx`
- `tests/security.test.ts`
- `tests/support/reviewer-fixture.mjs`
