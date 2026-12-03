# Ayalvi website

Public Dating and Friendship marketing, a server-only waitlist/referral flow, internal waitlist administration, and a reviewer gateway to the existing Supabase Edge Function.

Production and real-user beta remain NO-GO. Current restricted SQL/outbox contracts and rollout gates are in [the W-03/W-06 integration handover](docs/restricted-credentials-email-integration.md). See [the consolidated hardening review](docs/website-hardening-review.md) for findings, evidence, privacy status, backend handovers and release gates. Historical implementation notes in ADMIN.md, EMAIL.md, REFERRALS.md and INVITES.md do not authorize rollout or supersede this review.

## Local development and isolated validation

Use the patched Node version in .node-version (26.13.1 or a later compatible security patch), then npm ci. Copy .env.example to an ignored local environment file only for deliberately configured development. npm run dev starts local development. Fonts are bundled locally; no tracking provider is installed.

Use these credential-isolating commands for validation:

- npm run test:local
- npm run build:local
- node tests/local/distributed-abuse.local.mjs --browser (preflight-empty existing local stack required)
- npm run lint
- npm run typecheck
- npm run format:check
- npm run scan:security (requires a production build)
- npm run audit:dependencies (repeat weekly and before releases; public registry access required)

The local runner blanks project environment values, substitutes loopback-only backend URLs and synthetic canaries, disables email and analytics, and builds with collection closed. The existing local integration harness uses 57 backend migrations and temporary restricted logins over verified local TLS, then supplies those fixtures to browser servers on ports 3100, 3101 and 3102. Browser tests use installed Chrome, synthetic approved notices, actual restricted waitlist SQL and simulated reviewer Auth; the integration harness separately checks actual local Auth/MFA/Edge. Email delivery is exclusively mocked. They never validate a hosted Supabase project. The second website instance proves collection is closed without approved notices. Audit inventory/reports are ignored under .audit/. No scheduler or GitHub workflow is activated.

## Collection and privacy controls

Registration requires BOTH WAITLIST_COLLECTION_ENABLED=true and a complete AYALVI_LEGAL_INFORMATION_JSON contract with publicationApproved and operationalReviewApproved true. The server checks these before reading a signup or calling Supabase. The homepage reads the same gate per request. Missing or unapproved notices keep the form and API closed. This is a structural release gate; it is not proof of legal adequacy.

New and duplicate accepted registrations return exactly { success: true }. New registrations atomically enqueue mailbox-only welcome/referral delivery; normalized duplicates enqueue nothing. There is no public email-to-code lookup. The old receipt component is legacy compatibility and cannot be populated by the current signup API.

WAITLIST_PRIVACY_EMAIL_ENABLED is a separate default-off switch. Pausing collection does not disable existing rights requests. Proof links use a scrubbed fragment, expire after 30 minutes and require explicit POST confirmation; the existing backend binds hashes to the entry, purpose and single use. Proof requests atomically enqueue encrypted delivery material; only the separate existing backend worker contacts the provider. A neutral website receipt confirms neither delivery nor membership.

Notice/contact pages serve only approved configured public business information. They return not-found while unavailable. Do not invent or publish private founder details. NEXT_PUBLIC_SITE_URL is a configurable public origin; no future domain is assumed registered.

## Administration and reviewer access

Waitlist admin retains the server password/session and same-origin protections, using only the restricted admin SQL identity for masked reads and status actions. Public signup and mailbox proofs use the separate public SQL identity. Neither identity receives table access. No broad service credential or email-provider key is needed by the website.

Reviewer JWT, MFA, encrypted-session, revocation and cross-tab/media handling are unchanged. See [the reviewer MFA handover](docs/reviewer-mfa-integration.md) for the existing security contract.

Sensitive responses are private/no-store and noindex. Admin pages use nonce CSP; public static-compatible CSP retains inline Next hydration. Admin same-origin referrers preserve native-form Origin/CSRF checks while withholding external referrers. Public and reviewer routes share an origin/deployment; this is not an infrastructure isolation boundary.

## Release restrictions

Vercel Git deployment remains disabled. There are no GitHub deployment workflows. No migration, function, hosted setting, email, role or deployment was changed by this hardening pass. The website migration directory is historical: do not blindly push it into the shared backend. Resolve the gates in the review and obtain separate rollout approval first. npm run build:release additionally checks approved legal configuration; ordinary builds are for development/validation only.
