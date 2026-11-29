# Ayalvi website

Public Dating and Friendship marketing, a server-only waitlist/referral flow, internal waitlist administration, and a reviewer gateway to the existing Supabase Edge Function.

Production and real-user beta remain NO-GO. See [the consolidated hardening review](docs/website-hardening-review.md) for findings, evidence, privacy status, backend handovers and release gates. Historical implementation notes in ADMIN.md, EMAIL.md, REFERRALS.md and INVITES.md do not authorize rollout or supersede this review.

## Local development and isolated validation

Use the patched Node version in .node-version (26.13.1 or a later compatible security patch), then npm ci. Copy .env.example to an ignored local environment file only for deliberately configured development. npm run dev starts local development. Fonts are bundled locally; no tracking provider is installed.

Use these credential-isolating commands for validation:

- npm run test:local
- npm run build:local
- npm run test:e2e:local
- npm run lint
- npm run typecheck
- npm run format:check
- npm run scan:security (requires a production build)
- npm run audit:dependencies (repeat weekly and before releases; public registry access required)

The local runner blanks project environment values, substitutes loopback-only backend URLs and synthetic canaries, disables email and analytics, and builds with collection closed. Browser tests start dedicated fixture servers on ports 3100, 3101 and 3102. They use installed Chrome, synthetic approved notices, mocked email and in-memory backend responses. They never validate a hosted Supabase project. The second website instance proves collection is closed without approved notices. Audit inventory/reports are ignored under .audit/. No scheduler or GitHub workflow is activated.

## Collection and privacy controls

Registration requires BOTH WAITLIST_COLLECTION_ENABLED=true and a complete AYALVI_LEGAL_INFORMATION_JSON contract with publicationApproved and operationalReviewApproved true. The server checks these before reading a signup or calling Supabase. The homepage reads the same gate per request. Missing or unapproved notices keep the form and API closed. This is a structural release gate; it is not proof of legal adequacy.

New and duplicate accepted registrations return exactly { success: true }. Referral codes are delivered only to the mailbox when confirmation email is configured. There is no public email-to-code lookup. The old receipt component is legacy compatibility and cannot be populated by the current signup API.

WAITLIST_PRIVACY_EMAIL_ENABLED is a separate default-off switch. Pausing collection does not disable existing rights requests. Proof links use a scrubbed fragment, expire after 30 minutes and require explicit POST confirmation; the existing backend binds hashes to the entry, purpose and single use. Provider delivery failures are category-only logs; durable delivery/retry remains a backend handover.

Notice/contact pages serve only approved configured public business information. They return not-found while unavailable. Do not invent or publish private founder details. NEXT_PUBLIC_SITE_URL is a configurable public origin; no future domain is assumed registered.

## Administration and reviewer access

Waitlist admin uses a server-side shared-password check and signed 8-hour HttpOnly cookie; status actions are bounded and atomic through existing RPCs. Reviewer access uses Supabase password authentication, authoritative getUser plus ayalvi_reviewer app metadata on every protected request, and a Secure/HttpOnly/SameSite=Strict path-scoped access-token cookie capped at one hour. No refresh token or privileged key reaches browser code.

Reviewer media stays in component memory and uses short-lived, origin/bucket-constrained signed URLs. Hidden tabs, expiry, media errors and session-change broadcasts clear previews. Logout clears the cookie and attempts current Auth-session revocation. Immediate JWT replay revocation and mandatory MFA need backend enforcement. Native media controls cannot prevent authorized capture/download.

Sensitive responses are private/no-store and noindex. Admin pages use nonce CSP; public static-compatible CSP retains inline Next hydration. Admin same-origin referrers preserve native-form Origin/CSRF checks while withholding external referrers. Public and reviewer routes share an origin/deployment; this is not an infrastructure isolation boundary.

## Release restrictions

Vercel Git deployment remains disabled. There are no GitHub deployment workflows. No migration, function, hosted setting, email, role or deployment was changed by this hardening pass. The website migration directory is historical: do not blindly push it into the shared backend. Resolve the gates in the review and obtain separate rollout approval first. npm run build:release additionally checks approved legal configuration; ordinary builds are for development/validation only.
