# Website security, privacy and release readiness

Reviewed 29 November 2026. Local branch: `feature/website-hardening`, based on verified clean checkpoint `0163a8daa9bde83440f7180008db55e5908dce90`. Origin and worktree were verified. No commit, push, hosted access, deployment, migration, real email, real-user data/media access, role grant, paid service or scheduler activation occurred. Vercel Git deployment remains disabled; no GitHub workflow was introduced.

The mobile/backend checkpoint `f142a46b9bf3a8b185a61306fd408fd36a04a339` and its privacy documentation were read only. Its pre-existing CLI metadata modification was preserved. The supplied staging baseline is reference context, not independently revalidated hosted evidence. No backend interface or migration was changed; the P-04 cohort was not accessed.

## Findings and remediation

| Finding                                                                                                                             | Severity / evidence                                                                                                                     | Result                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signup could collect data without approved operator/privacy information; the old release script did not protect direct API requests | High privacy/release defect; reproduced from route and configuration behavior                                                           | Server gate requires explicit `WAITLIST_COLLECTION_ENABLED=true` AND a complete approved legal contract. Missing approvals reject before body/database/email work; the homepage uses the same runtime gate. Negative unit and actual HTTP tests pass. Rights requests have a separate switch.                                     |
| Advisory-affected dependency versions                                                                                               | npm baseline: 16 affected package entries, including 1 critical, 6 high and 9 moderate; not 16 proven remotely exploitable website bugs | Next/Next ESLint config 16.3.5 → 16.4.6; Vitest 5.0.0 → 5.1.2; React/React DOM 19.3.0 → 19.3.1; compatible transitive fixes. Final registry audit: zero advisories. ImageResponse exists, but its content is static; attacker-controlled execution was not demonstrated. No binary-argument `use cache` implementation was found. |
| Node 26.13.0 predates the current security patch                                                                                    | High runtime maintenance issue; actual local version checked against official release                                                   | Minimum 26.13.1 recorded in engines and .node-version. Official Windows archive was SHA-256 checked and used locally. Global/provider runtimes were not changed or verified.                                                                                                                                                      |
| Missing CSP and HSTS                                                                                                                | Medium defense gap; actual response checks                                                                                              | Public CSP constrains resources, forms, objects, framing and script attributes. Sensitive admin documents use fresh nonces and strict-dynamic. HSTS max-age one year, without subdomain/preload commitment.                                                                                                                       |
| Late reviewer decision completion could restart queue work after hide/session invalidation                                          | Medium privacy/reliability risk; deferred-response regression                                                                           | Generation checks discard stale completion. Fixed BroadcastChannel events clear other tabs on native login/logout submission; no identity/token enters the channel. Tests cover hidden tabs and cross-tab logout.                                                                                                                 |
| Logout only cleared the reviewer cookie                                                                                             | Medium session lifecycle gap                                                                                                            | Logout now attempts local Auth-session revocation with a bounded request and always clears the cookie. Immediate access-JWT replay revocation still requires backend enforcement; no false guarantee is made.                                                                                                                     |
| Unbounded body arrival and backend waits; redirects could be followed with API-key headers                                          | Medium availability/credential-defense gap                                                                                              | Shared byte-bounded, UTF-8-validating body reader with 10-second deadline and cancellation; backend fetches use no-store, redirect:error and 15-second deadline; reviewer request deadlines and client recovery states added. SDK email delivery is not a durable queue.                                                          |
| Platform IP budget used a header that an upstream proxy can overwrite                                                               | Medium abuse-control weakness, conditional on proxy topology                                                                            | Uses Vercel's platform forwarding header only on Vercel; spoofed generic forwarding headers cannot rotate the budget. Per-process action ceilings added. This remains best-effort rather than distributed protection.                                                                                                             |
| Malformed privacy JSON returned a service failure                                                                                   | Low reliability defect                                                                                                                  | Safe 400, no proof work. Form submission locks and timeouts prevent repeated dispatch/stuck pending states.                                                                                                                                                                                                                       |
| Privacy page lacked skip-link target and normal document layout                                                                     | Low accessibility defect                                                                                                                | Main landmark now has the shared target/layout. Browser keyboard and accessibility checks pass.                                                                                                                                                                                                                                   |

Source and negative tests found no exploitable SQL/command/template injection, unsafe HTML execution, public data enumeration, open redirect, path traversal, arbitrary upload handler or arbitrary-URL server fetch in the reviewed website routes. React escapes displayed data, actions use allowlisted contracts/RPC parameters, media origins/buckets are constrained, and redirects use fixed local destinations. This is an evidence-scoped review, not an exhaustive penetration-test or ASVS certification. Baselines: [OWASP Top 10:2025](https://top10.owasp.org/2025/) and [ASVS 5](https://asvs.owasp.org/).

## API access and abuse matrix

All mutation routes expose POST only. Unexpected fields are rejected by their contracts. Sensitive replies use private/no-store; browser CORS access is not enabled.

| Route                        | Authentication / authorization                                                        | Input / CSRF                                                                                                               | Local budget                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| /api/waitlist                | Public, server legal/collection gate; server-only persistence                         | 4 KiB, email normalization, adult confirmation, enum fields, honeypot, unexpected-field rejection; foreign Origin rejected | 5/client and 30/global per 15 minutes, per process                               |
| /api/waitlist/privacy        | Public mailbox proof workflow; independent default-off delivery flag                  | Exact Origin; 1 KiB; action/purpose/email/token allowlist; explicit confirmation, no GET mutation                          | Same submission budget; backend proof issuance also serialized per entry/purpose |
| /admin/session               | Configured shared password, constant-time digest comparison                           | Exact Origin; 1 KiB, single password field                                                                                 | 5/client, 30/global per 15 minutes                                               |
| /admin/logout                | Cookie clearing only                                                                  | Exact Origin; fixed redirect                                                                                               | No body/database action; no separate quota                                       |
| /admin/waitlist/status       | Valid signed admin cookie; authorization repeated in adapter                          | Exact Origin; 8 KiB; UUIDs, expected states, transitions, block confirmation, max 25 entries                               | 60/client, 600/global per 15 minutes                                             |
| /admin/verifications/session | Supabase password authentication; authoritative user lookup and reviewer app_metadata | Exact Origin; 4 KiB, only email/password, bounded session                                                                  | 5/client, 30/global per 15 minutes                                               |
| /admin/verifications/logout  | Current cookie only for bounded self-session logout                                   | Exact Origin; fixed redirect; cookie clearing survives Auth outage                                                         | No separate quota; outbound deadline 5 seconds                                   |
| /admin/verifications/review  | getUser and reviewer app_metadata on every request; Edge authorizes again             | Exact Origin before upstream work; 4 KiB; only list/get/approve/reject and controlled reason codes                         | 120/client, 1000/global per 15 minutes                                           |

Limits are bounded in-memory maps with hashed IP keys and no raw-IP application logging. They reset across instances/restarts and can cause a conservative shared denial under sustained abuse. Platform-wide protection is a release gate. Honeypots and Origin checks do not authenticate bots. Direct backend browser access is restricted by the inspected SQL grants, not by Origin or UI visibility.

## Reviewer portal and isolation

Reviewer auth uses a publishable key, authoritative getUser and non-editable reviewer app metadata; client-editable metadata cannot grant access. Cookies are HttpOnly, Secure in production, Strict SameSite, scoped to /admin/verifications, and limited to token lifetime or one hour. No refresh token is exposed/persisted. Role changes are checked per request. The separate waitlist admin cookie is signed, lasts eight hours and is revoked globally by password rotation, not individually by a shared session store.

The browser only receives the selected review's minimized name/age/city/submission date and five-minute signed media URLs after authorized POST. Raw user IDs, email, DOB and database paths are filtered out. Native media bypasses image optimization; no URLs enter browser storage or analytics. Hide, pagehide, expiry, errors and session invalidation clear previews. Concurrent decisions use existing backend locking/idempotence; evidence finalization and deletion remain backend responsibilities. Controls that hide download affordances cannot prevent an authorized reviewer from saving/capturing evidence.

Native login/logout forms retain same-origin referrers: a no-referrer experiment caused Chromium to submit Origin:null and was corrected without relaxing CSRF checks. Sensitive JSON and public token/referral routes retain no-referrer. Actual login, action and logout browser journeys pass under nonce CSP. Public CSP retains unsafe-inline for static Next hydration; it is not claimed to be a strict nonce policy. Development-only unsafe-eval supports Next development tooling and is absent in production.

Public pages and administrative routes share an origin, runtime and deployment. They have separate authorization and cache boundaries, but no physical infrastructure separation. The waitlist server secret has broader project authority than a purpose-scoped database identity. A public-server compromise therefore has a larger backend impact than the intended waitlist RPC surface. No new restricted moderation or privacy-case portal was exposed; the reviewer action allowlist cannot call those interfaces.

MFA enrollment/challenge is not implemented by this password portal, and backend AAL2/session_id enforcement is not present in the inspected flow. A removed Auth session does not itself invalidate an already issued access JWT everywhere. [Supabase session guidance](https://supabase.com/docs/guides/auth/sessions) supports the required backend handover. Approval/rejection audit columns exist in the backend; a complete immutable audit trail, retention policy and per-person attribution for shared-password admin actions are not claimed.

## Website privacy matrix

| Finding                      | Website status                                                        | Evidence / unresolved dependency                                                                                                                                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P-01 operator and notices    | Partially implemented; awaiting legal/operational decisions           | Approved plain-text configuration only, escaped rendering, structural release checks and collection gate. Natural-person Swiss operation is retained. No identity/address/contact invented. Actual lawful notices and public business contacts remain unresolved. |
| P-02 sensitive data          | Partial; awaiting legal decisions                                     | Waitlist gender/preferences offer prefer-not-to-say, but inference risk remains. Reviewer evidence is sensitive. Necessity, purpose/legal basis and any special-category condition/choice require review. Collection stays closed by default.                     |
| P-03 photo metadata          | Backend-dependent; capture/upload not applicable to website           | No public upload path. Reviewer only displays authorized backend media. Trusted ingestion/enforcement state cannot be inferred from website tests.                                                                                                                |
| P-04 media lifecycle         | Backend-dependent; partial website controls validated                 | No persistent reviewer URL storage; hide/expiry clear previews. Storage retention, orphan cleanup, backups and cohort validation remain backend work. No P-04 cohort access.                                                                                      |
| P-05 video cleanup           | Backend-dependent                                                     | Uses existing finalization Edge contract. Queue/worker activation, deletion retries and physical erasure were not changed or run.                                                                                                                                 |
| P-06 rights                  | Partial; backend and operational dependencies                         | Website supports explicit mailbox-confirmed unsubscribe/deletion with hashed proofs. Broader rights workflow, identity verification, operator handling, export delivery and response procedures remain backend/operational work.                                  |
| P-07 child safety/moderation | Partial; backend/operational dependencies                             | Adult confirmation and community rules exist; no age-verification guarantee. No new moderation role or portal; staffing/escalation/evidence procedures remain unresolved.                                                                                         |
| P-08 providers/transfers     | Source inventory complete; contracts/settings unverified              | Vercel, Supabase, Resend, GitHub; local fonts, no analytics provider. Actual regions, retention, DPA coverage, subprocessors and transfer safeguards require account/legal review.                                                                                |
| P-09 DPIA/incidents          | Awaiting operational/legal decisions                                  | Read-only backend draft does not establish website DPIA approval, trained response coverage or incident processes.                                                                                                                                                |
| P-10 minimization            | Partial; implemented controls validated                               | Minimized reviewer payloads, masked admin emails, bounded fields and category-only logs. Necessity/retention of waitlist gender/preferences/source/UTM and referral identifiers remains a decision.                                                               |
| P-11 waitlist privacy        | Partial; local behavior validated, backend/deployed behavior separate | Uniform HTTP responses and mailbox-only codes; proof adapter/TTL/purpose/single-use contract inspected; synthetic route and DB tests. Real delivery, backend proof-RPC execution and live collection compliance not verified.                                     |
| P-12 storage/session/logging | Partial; local controls validated, provider/session handovers open    | HttpOnly cookies, sessionStorage referral TTL, no reviewer storage, cache policies, safe logs, stale-response and cross-tab tests. Provider request-log retention/redaction and immediate token revocation unverified.                                            |
| P-13 copy/defaults/branding  | Partial; implementation validated, final copy review open             | Brand and Dating-first/Friendship positioning preserved; no new tracking or invented legal guarantees. No claims of complete privacy/accessibility compliance.                                                                                                    |

## Waitlist/referral and founder privacy evidence

Accepted new, duplicate and case/space-variant submissions return the same 200 JSON with success:true and no code/duplicate flag. Email is trimmed/lowercased. Referral codes are mailbox-only; the old receipt UI is compatibility code, not a new API receipt. No email-to-code lookup exists. Existing SQL normalizes independently, serializes by email, enforces uniqueness and performs referral insertion/count updates atomically. Browser roles have no table/RPC access; the service role gets intended RPC execution rather than direct waitlist table operations.

The backend reference binds 32-byte random proof hashes to entry UUID/purpose, expires them after 30 minutes, serializes issuance and atomically consumes once; deletion severs referral links/counts and unsubscribe blocks invitations. Website adapter tests cover hashes, neutral/replayed outcomes, bounds, safe failures and fragment scrubbing. Backend proof SQL was inspected, not executed by this website pass. Email acceptance is not inbox delivery. Missing configuration and provider errors log fixed categories; lost delivery can strand a confirmation/referral or consume a proof issuance window. Durable retry/outbox remains open. No signup retention TTL was invented.

Local source/browser scans found no unnecessary founder identity, personal contact, Windows username/path, privileged credential or internal-key marker in the generated public assets. Actual local secret values were compared in memory without printing them. Environment files and reports are ignored, browser source maps are disabled/absent, and /.env, /.git/config and source-config HTTP probes return 404. Git metadata was not rewritten or hidden. Approved legally required operator information must still be published after review. No live website was inspected or changed: the local closed gate does not prove an already deployed waitlist has stopped collection. Operator review of deployed collection is an immediate separate operational concern.

## Providers, dependency maintenance and deployment

Source-verified uses: Vercel hosting configuration with Git deployment disabled; server Supabase Auth/RPC/Storage gateway; optional Resend transactional email; GitHub source remote. No Actions workflow, external runtime fonts, CDN script or analytics SDK exists. The existing optional event bridge is disabled and suppresses admin events; no tracker was added.

Official documentation was reviewed for [Next CSP](https://nextjs.org/docs/app/guides/content-security-policy), [Vercel protected deployments](https://vercel.com/docs/deployment-protection), [WAF](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting), [forwarding headers](https://vercel.com/docs/headers/request-headers), [regions](https://vercel.com/docs/functions/configuring-functions/region), [DPA](https://vercel.com/legal/dpa), [Supabase residency/transfers](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq), [Supabase DPA](https://supabase.com/legal/customer-resources/data-processing-addendum), [Resend DPA](https://resend.com/legal/dpa), [Resend security](https://resend.com/docs/security), and [GitHub subprocessors](https://docs.github.com/en/site-policy/privacy-policies/github-subprocessors). These documents do not verify account configuration or establish executed contract coverage. Hosting regions are not pinned here; actual project/backups, CDN, support access, preview protections, log retention, transfer safeguards and DPA coverage remain unverified. No hosted setting or contract was changed.

[Vercel Hobby](https://vercel.com/docs/plans/hobby) is restricted to personal/non-commercial use; it is not assumed suitable for planned commercial operation. The actual plan was not accessed. Resolve hosting suitability within the confirmed no-additional-paid-services constraint before launch; no upgrade or architecture switch was made.

Weekly/pre-release command: `npm run audit:dependencies`. It validates the lock/root manifest and installed peer graph, inventories resolved direct/transitive/build/test dependencies with integrity/license metadata, and queries current advisory/outdated/deprecation metadata. Generated reports remain ignored in .audit/. It fails on unavailable audit/update metadata, invalid peers or advisory matches. It is not a license certification or binary SBOM. No weekly scheduler was activated.

Final inventory: 580 locked package entries; npm advisories: 0. ESLint 9.39.5 is an unresolved development-only EOL dependency ([official support policy](https://eslint.org/version-support/)). ESLint 10 was tested but rejected after the full graph exposed incompatible Next plugin peers. No forced override was retained; installed peer graph is valid. Other available non-security/major updates are recorded rather than blindly applied. Security references: [Next advisories](https://github.com/vercel/next.js/security/advisories) and [Node 26.13.1 security release](https://nodejs.org/en/blog/release/v26.13.1/). Provider/global runtime patch status remains unverified.

## Reliability, accessibility, SEO and measurements

Forms use synchronous submission locks, deadlines and calm retry feedback. Backend requests cannot follow redirects with API keys. Malformed privacy input is a client error. Reviewer late completions cannot restore queue work after invalidation. Cross-tab session changes, native login/logout, unauthorized/expired cookies, RSC requests, stale decisions, empty states and mobile reviewer controls have synthetic coverage.

Desktop/tablet/mobile widths 1440, 820, 440, 412, 390 and 375 were exercised, with no horizontal overflow or narrow-phone decorative overlap; the mobile CTA remains above the fold. Keyboard skip/focus, field labels/errors, 200% root text scaling and reduced motion pass browser checks. Axe reports no detected WCAG A/AA violations on eight public/login pages plus both authenticated consoles, on desktop and mobile. This does not certify WCAG 2.2 AA; screen-reader, physical-device/native video and broader usability checks remain.

Titles, descriptions, Open Graph image, Twitter metadata, sitemap, robots and favicon are present. Homepage canonical origin is configurable and validated without credentials/query/path; future domain ownership is not assumed. Unpublished legal pages are omitted from the sitemap. Admin/API/referral/privacy routes are excluded from indexing; authorization is independently enforced. Approved synthetic legal endpoints and metadata assets load in tests. Real legal pages intentionally remain unavailable without approval.

Final single-run local lab baseline, unthrottled Chrome with synthetic services:

| Metric                           | Desktop       | Emulated mobile |
| -------------------------------- | ------------- | --------------- |
| LCP                              | 288 ms        | 348 ms          |
| CLS during measured initial load | 0.00149       | 0               |
| TTFB                             | 11 ms         | 13.3 ms         |
| DOM content loaded               | 245.9 ms      | 322.1 ms        |
| Encoded JS resources             | 141,548 bytes | 141,548 bytes   |

These are measurements of this local build, not field Core Web Vitals or an improvement over the original checkpoint. INP, real networks/devices/CDN, origin load, cache efficiency and production performance were not measured. Public non-sensitive pages/assets remain static where possible; homepage rendering is dynamic to reflect the collection gate and admin is dynamic for auth/nonces. No unsupported performance gain is claimed.

## Validation and remaining release gates

- Unit/integration/negative tests: 223 passed, 0 failed, 26 files; includes PGlite waitlist/referral/admin atomicity/access tests and mocked mailbox/Auth/email/Edge tests.
- Browser: 32 passed, 2 intentionally skipped, 0 failed, 34 total. The duplicate mobile copy of the once-only synthetic API test is skipped; the desktop responsive test itself covers all six widths, so its redundant mobile copy is skipped.
- Actual HTTP: headers/nonces/no-store/no CORS, unauthorized access, closed collection, signup/duplicate/normalized signup, invalid enums/adult/honeypot/unexpected fields, malformed JSON and 4 KiB bounds passed against loopback services.
- Formatter, lint, typecheck, isolated production build, dependency audit, source/client/HTML scans and git diff checks passed. The final command results are recorded in the completion message. No real email was sent; in-memory synthetic signup fixtures disappear with the local server.
- No hosted/local Supabase service was exercised. PGlite and synthetic HTTP are not proof of hosted Postgres/RLS/Auth/Storage configuration, proof-RPC execution or actual media cleanup. No remote fallback was used.
- No source/backend migration was changed. No hosted deployment action is required or authorized by this report.

Backend handover requirements before real beta:

1. Provide shared durable budgets (or verified platform protection) for public signup, proof issuance/consumption, login and privileged actions. Use bounded TTL/atomic consumption and purpose-scoped pseudonymous keys; avoid raw IP/email logs. Keep current direct table/RPC browser restrictions.
2. Enforce reviewer MFA/AAL2 and active session_id/lifetime checks in the trusted backend, including signed-media issuance and decisions. Preserve role checks, snapshot integrity, idempotence and purpose-limited audit records; define revocation of already issued five-minute URLs. Coordinate the portal challenge flow before enabling mandatory enforcement; do not grant real roles for testing.
3. Replace the website's broad project server identity with an approved identity scoped to the needed waitlist/admin RPCs, or approve equivalent deployment/data isolation. Do not silently give the public runtime mobile-wide privileges.
4. Design transactional email/outbox retry for confirmation/referral and mailbox proofs, safe provider idempotency/backoff and expiry/issuance-window recovery, without exposing membership or turning duplicate signup into a code lookup. Define retention/proof cleanup and unsubscribe semantics. No mail scheduler was activated here.
5. Independently validate existing proof RPCs and reviewer snapshot/finalization/cleanup against isolated synthetic local services and later separately approved staging. Website work must not push its historical migrations into the shared backend. P-04/P-05 schedules, retained cohort and disabled moderation/rights frameworks remain outside this change.

Legal/operational gates: approve real operator notices/contact channels, sensitive-data necessity/legal basis, retention/deletion and outreach purposes; resolve DPA/transfer/region/logging evidence; complete DPIA/incident/child-safety/rights operating procedures; validate mailbox delivery with separately approved test accounts; verify preview protection and provider runtime/plan suitability; resolve the ESLint support gap and reviewer MFA/revocation/isolation handovers. A future domain and business address/mailboxes remain deferred decisions; no identity was fabricated or disclosed.

Recommendation: local hardening is reviewable and automated checks pass. Production, public collection and real-user beta remain **NO-GO**. A build is not rollout approval. Any staging rollout, hosted collection pause or provider change needs its own explicit authorization after these gates are reviewed.

## Exact changed files

The following inventory includes preserved edits and new files from this hardening pass, relative to the website repository. Generated reports, local tool downloads and build/browser artifacts are ignored.

- `.env.example`
- `.gitignore`
- `.node-version`
- `.prettierignore`
- `EMAIL.md`
- `README.md`
- `REFERRALS.md`
- `app/admin/verifications/layout.tsx`
- `app/admin/verifications/logout/route.ts`
- `app/admin/verifications/review/route.ts`
- `app/admin/waitlist/status/route.ts`
- `app/api/waitlist/privacy/route.ts`
- `app/api/waitlist/route.ts`
- `app/page.tsx`
- `app/robots.ts`
- `app/sitemap.ts`
- `app/waitlist/privacy/page.tsx`
- `components/admin/entry-controls.tsx`
- `components/reviewer/console.tsx`
- `components/reviewer/session-boundary.tsx`
- `components/waitlist/form.tsx`
- `docs/website-hardening-review.md`
- `eslint.config.mjs`
- `lib/admin/data.ts`
- `lib/admin/http.ts`
- `lib/admin/mutations.ts`
- `lib/admin/rate-limit.ts`
- `lib/constants/site.ts`
- `lib/legal/collection.ts`
- `lib/reviewer/client.ts`
- `lib/reviewer/edge.ts`
- `lib/reviewer/http.ts`
- `lib/security/body.ts`
- `lib/security/headers.ts`
- `lib/supabase/transport.ts`
- `lib/supabase/waitlist-privacy.ts`
- `lib/supabase/waitlist.ts`
- `next.config.ts`
- `ops/dependency-audit.mjs`
- `package-lock.json`
- `package.json`
- `playwright.config.ts`
- `proxy.ts`
- `scripts/local-validation.mjs`
- `scripts/scan-security.mjs`
- `tests/admin-security.test.ts`
- `tests/collection-gate.test.tsx`
- `tests/e2e/admin.spec.ts`
- `tests/e2e/hardening.spec.ts`
- `tests/e2e/reviewer.spec.ts`
- `tests/email.test.ts`
- `tests/http-hardening.test.ts`
- `tests/public-copy.test.tsx`
- `tests/reviewer-security.test.ts`
- `tests/reviewer-ui.test.tsx`
- `tests/security.test.ts`
- `tests/setup.ts`
- `tests/support/admin-rpc-server.mjs`
- `tests/support/reviewer-fixture.mjs`
- `tests/ui.test.tsx`
- `tests/waitlist-privacy.test.ts`
- `tests/waitlist.test.ts`
