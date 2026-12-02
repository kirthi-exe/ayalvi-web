// @vitest-environment node
import { beforeEach, afterEach, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/security/budget", async (original) => ({
  ...(await original<object>()),
  consumeAdmission: vi.fn(async () => {}),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw Error("REDIRECT:" + path);
  },
}));
const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  client: vi.fn(),
  user: vi.fn(),
  claims: vi.fn(),
  signin: vi.fn(),
  refresh: vi.fn(),
  restore: vi.fn(),
  factors: vi.fn(),
  enroll: vi.fn(),
  unenroll: vi.fn(),
  challenge: vi.fn(),
  verify: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.client }));
vi.mock("@/lib/admin/rate-limit", () => ({
  createLoginLimiter: () => () => true,
}));
import { POST as review } from "@/app/admin/verifications/review/route";
import { POST as login } from "@/app/admin/verifications/session/route";
import { POST as logout } from "@/app/admin/verifications/logout/route";
import { POST as mfa } from "@/app/admin/verifications/mfa/action/route";
import { POST as refresh } from "@/app/admin/verifications/session/refresh/route";
import Verifications from "@/app/admin/verifications/page";
import { reviewerAccess } from "@/lib/reviewer/auth";
import { reviewerConfig } from "@/lib/reviewer/client";
import {
  reviewerCookie,
  sessionContext,
  sealSession,
  openSession,
  readReviewerSession,
  clearReviewerSession,
  writeReviewerSession,
  type ReviewerSession,
} from "@/lib/reviewer/session";
import { NextResponse } from "next/server";
import { consumeAdmission, BudgetFailure } from "@/lib/security/budget";
const id = "00000000-0000-4000-8000-000000000001",
  sid = "00000000-0000-4000-8000-000000000002";
const summary = {
  submission_id: id,
  first_name: "Anu",
  age: 28,
  city: "Local",
  submitted_at: "2026-10-01T10:00:00Z",
  email: "hidden@example.test",
  user_id: "hidden",
  video_path: "hidden",
};
let jar: Map<string, string>;
const sample = (changes: Partial<ReviewerSession> = {}): ReviewerSession => ({
  handle: "a".repeat(32),
  revision: 0,
  access: "reviewer-token",
  refresh: "fixture-refresh",
  expires: Math.floor(Date.now() / 1000) + 3600,
  started: Date.now(),
  elevated: true,
  ...changes,
});
function seed(s = sample()) {
  jar.set(reviewerCookie(), s.handle);
  jar.set(`${reviewerCookie()}-${s.handle}-${s.revision}`, sealSession(s));
  return s;
}
function accept(response: NextResponse) {
  for (const c of response.cookies.getAll())
    if (c.maxAge === 0) jar.delete(c.name);
    else jar.set(c.name, c.value);
}
const req = (
  path: string,
  body: unknown,
  context = sessionContext(sample()),
  origin = "https://web.test",
) =>
  new Request("https://web.test/admin/verifications/" + path, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "x-reviewer-context": context,
    },
    body: JSON.stringify(body),
  });
const reviewReq = (body: unknown, context?: string) =>
  req("review", body, context);
const loginReq = () =>
  new Request("https://web.test/admin/verifications/session", {
    method: "POST",
    headers: {
      origin: "https://web.test",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "email=reviewer%40example.test&password=test-only",
  });
const logoutReq = (context = sessionContext(sample())) =>
  new Request("https://web.test/admin/verifications/logout", {
    method: "POST",
    headers: {
      origin: "https://web.test",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ context }),
  });
const claims = (aal = "aal2") => ({
  data: {
    claims: {
      sub: id,
      session_id: sid,
      role: "authenticated",
      aal,
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
  },
  error: null,
});
beforeEach(() => {
  vi.mocked(consumeAdmission).mockResolvedValue(undefined);
  vi.stubEnv("REVIEW_SUPABASE_URL", "https://review.example");
  vi.stubEnv("REVIEW_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test_only");
  vi.stubEnv(
    "REVIEW_SESSION_ENCRYPTION_KEY",
    Buffer.alloc(32, 42).toString("base64url"),
  );
  jar = new Map();
  mocks.cookies.mockResolvedValue({
    get: (name: string) =>
      jar.has(name) ? { value: jar.get(name) } : undefined,
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  });
  mocks.claims.mockResolvedValue(claims());
  mocks.user.mockResolvedValue({
    data: { user: { id, app_metadata: { ayalvi_reviewer: true } } },
    error: null,
  });
  mocks.restore.mockResolvedValue({ data: { session: {} }, error: null });
  mocks.factors.mockResolvedValue({
    data: { all: [{ id: sid, factor_type: "totp", status: "verified" }] },
    error: null,
  });
  mocks.enroll.mockResolvedValue({
    data: {
      id: sid,
      type: "totp",
      totp: {
        secret: "JBSWY3DPEHPK3PXP",
        qr_code:
          'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg"/>',
      },
    },
    error: null,
  });
  mocks.unenroll.mockResolvedValue({ error: null });
  mocks.challenge.mockResolvedValue({ data: { id: sid }, error: null });
  mocks.verify.mockResolvedValue({
    data: {
      access_token: "elevated-token",
      refresh_token: "elevated-refresh",
      expires_in: 3600,
    },
    error: null,
  });
  mocks.refresh.mockResolvedValue({
    data: {
      session: {
        access_token: "refreshed-token",
        refresh_token: "refreshed-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      },
    },
    error: null,
  });
  mocks.signin.mockResolvedValue({
    data: {
      session: {
        access_token: "reviewer-token",
        refresh_token: "fixture-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      },
    },
    error: null,
  });
  mocks.client.mockReturnValue({
    auth: {
      getClaims: mocks.claims,
      getUser: mocks.user,
      signInWithPassword: mocks.signin,
      refreshSession: mocks.refresh,
      setSession: mocks.restore,
      mfa: {
        listFactors: mocks.factors,
        enroll: mocks.enroll,
        unenroll: mocks.unenroll,
        challenge: mocks.challenge,
        verify: mocks.verify,
      },
    },
  });
  mocks.fetch.mockImplementation(async (url: string) =>
    url.includes("/rpc/")
      ? Response.json(true)
      : Response.json({ reviews: [summary] }),
  );
  vi.stubGlobal("fetch", mocks.fetch);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("denies signed-out and legacy token cookies before contacting providers", async () => {
  expect((await review(reviewReq({ action: "list" }))).status).toBe(401);
  jar.set(reviewerCookie(), "legacy-access-token");
  expect((await reviewerAccess()).kind).toBe("unauthorized");
  expect(mocks.client).not.toHaveBeenCalled();
  await expect(Verifications()).rejects.toThrow(
    "REDIRECT:/admin/verifications/login",
  );
});
it("denies AAL1 reviewers and direct API MFA bypass attempts before review data", async () => {
  seed(sample({ elevated: false }));
  mocks.claims.mockResolvedValue(claims("aal1"));
  const res = await review(reviewReq({ action: "list", aal: "aal2" }));
  expect(res.status).toBe(403);
  expect((await res.json()).code).toBe("reviewer_mfa_required");
  expect(mocks.fetch).not.toHaveBeenCalled();
  await expect(Verifications()).rejects.toThrow(
    "REDIRECT:/admin/verifications/mfa",
  );
});
it.each(["aal1", "aal2"])(
  "denies nonreviewers at %s despite editable metadata",
  async (aal) => {
    seed();
    mocks.claims.mockResolvedValue(claims(aal));
    for (const app_metadata of [
      {},
      { ayalvi_reviewer: false },
      { ayalvi_reviewer: "true" },
    ]) {
      mocks.user.mockResolvedValue({
        data: {
          user: { id, app_metadata, user_metadata: { ayalvi_reviewer: true } },
        },
        error: null,
      });
      expect((await review(reviewReq({ action: "list" }))).status).toBe(403);
    }
    expect(mocks.fetch).not.toHaveBeenCalled();
  },
);
it("binds verified claims to current identity", async () => {
  seed();
  mocks.user.mockResolvedValue({
    data: { user: { id: sid, app_metadata: { ayalvi_reviewer: true } } },
    error: null,
  });
  expect((await reviewerAccess()).kind).toBe("unauthorized");
});
it("authorizes the server shell through the user-JWT RPC and returns no tokens/media", async () => {
  seed();
  const page = await Verifications();
  expect(page.props.className).toBe("wrap reviewer-wrap");
  expect(JSON.stringify(page)).not.toMatch(
    /reviewer-token|signed_url|hidden@example/,
  );
  expect(mocks.fetch.mock.calls[0][0]).toContain(
    "/rpc/reviewer_authorize_session",
  );
  expect(mocks.fetch.mock.calls[0][1].headers.Authorization).toBe(
    "Bearer reviewer-token",
  );
});
it.each([
  [401, "reviewer_session_invalid"],
  [403, "reviewer_mfa_required"],
  [403, "reviewer_access_required"],
  [503, "reviewer_authorization_unavailable"],
] as const)(
  "handles backend authorization %s/%s safely",
  async (status, code) => {
    seed();
    mocks.fetch.mockResolvedValue(
      Response.json(
        {
          code: status === 403 ? "PT403" : code,
          message: code,
          private: "private-provider-detail",
        },
        { status },
      ),
    );
    const res = await review(reviewReq({ action: "list" }));
    expect(res.status).toBe(status);
    expect((await res.json()).code).toBe(code);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  },
);
it("current-user and authorization failures fail closed without raw details", async () => {
  seed();
  mocks.user.mockRejectedValue(Error("private-auth-detail"));
  const res = await review(reviewReq({ action: "list" }));
  expect(res.status).toBe(503);
  expect(await res.text()).not.toContain("private-auth-detail");
});
it("list forwards only user JWT and sanitizes returned identity fields", async () => {
  seed();
  const res = await review(reviewReq({ action: "list" }));
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect((await res.json()).reviews[0]).toEqual({
    submission_id: id,
    first_name: "Anu",
    age: 28,
    city: "Local",
    submitted_at: summary.submitted_at,
  });
  const call = mocks.fetch.mock.calls.at(-1)!;
  expect(call[0]).toContain("/functions/v1/review-profile-verification");
  expect(call[1].headers.Authorization).toBe("Bearer reviewer-token");
  expect(JSON.parse(call[1].body)).toEqual({
    action: "list",
    limit: 100,
    offset: 0,
  });
});
it("requires the current UI binding so an old tab cannot operate under a replacement account", async () => {
  const old = seed();
  const replacement = seed(sample({ handle: "b".repeat(32) }));
  expect(sessionContext(old)).not.toBe(sessionContext(replacement));
  const res = await review(reviewReq({ action: "list" }, sessionContext(old)));
  expect(res.status).toBe(409);
  expect((await res.json()).code).toBe("reviewer_context_changed");
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});
it("get bounds media lifetime and strips private fields", async () => {
  seed();
  mocks.fetch.mockImplementation(async (url: string) =>
    url.includes("/rpc/")
      ? Response.json(true)
      : Response.json({
          ...summary,
          video_signed_url:
            "https://review.example/storage/v1/object/sign/profile-verification-videos/v.mp4?token=test",
          profile_photo_signed_urls: [
            "https://review.example/storage/v1/object/sign/profile-photos/p.jpg?token=test",
          ],
          expires_in_seconds: 999,
        }),
  );
  const res = await review(reviewReq({ action: "get", submission_id: id }));
  const data = await res.json();
  expect(data.expires_in_seconds).toBe(300);
  expect(data.email).toBeUndefined();
  expect(data.user_id).toBeUndefined();
  expect(data.video_path).toBeUndefined();
});
it("rejects untrusted media origins", async () => {
  seed();
  mocks.fetch.mockImplementation(async (url: string) =>
    url.includes("/rpc/")
      ? Response.json(true)
      : Response.json({
          ...summary,
          video_signed_url: "https://evil.test/private",
          profile_photo_signed_urls: [],
        }),
  );
  expect(
    (await review(reviewReq({ action: "get", submission_id: id }))).status,
  ).toBe(503);
});
it("preserves approved actions and controlled rejection reasons", async () => {
  seed();
  mocks.fetch.mockImplementation(async (url: string) =>
    url.includes("/rpc/")
      ? Response.json(true)
      : Response.json({ finalized: true, private: "discard" }),
  );
  for (const body of [
    { action: "approve", submission_id: id },
    ...["video_unclear", "appearance_mismatch", "technical_issue"].map(
      (reason_code) => ({ action: "reject", submission_id: id, reason_code }),
    ),
  ]) {
    expect(await (await review(reviewReq(body))).json()).toEqual({
      finalized: true,
    });
    expect(JSON.parse(mocks.fetch.mock.calls.at(-1)![1].body)).toEqual(body);
  }
});
it("rejects malformed bodies, extra fields and cross-origin requests", async () => {
  seed();
  for (const body of [
    { action: "approve", submission_id: "bad" },
    { action: "reject", submission_id: id },
    { action: "reject", submission_id: id, reason_code: "other" },
    { action: "approve", submission_id: id, notes: "no" },
  ])
    expect((await review(reviewReq(body))).status).toBe(400);
  expect(
    (
      await review(
        req(
          "review",
          { action: "list" },
          sessionContext(sample()),
          "https://evil.test",
        ),
      )
    ).status,
  ).toBe(403);
  expect(mocks.fetch.mock.calls.every(([url]) => url.includes("/rpc/"))).toBe(
    true,
  );
});
it("never accepts a service key in the reviewer configuration", () => {
  vi.stubEnv("REVIEW_SUPABASE_PUBLISHABLE_KEY", "sb_secret_invalid_test_only");
  expect(() => reviewerConfig()).toThrow("Reviewer unavailable");
});
it("encrypts access and refresh tokens and requires a separate server key", async () => {
  vi.stubEnv("NODE_ENV", "production");
  const s = seed();
  const response = NextResponse.json({});
  await writeReviewerSession(response, s, true);
  expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/);
  expect(response.headers.get("set-cookie")).toMatch(/Secure/);
  expect(response.headers.get("set-cookie")).toMatch(/SameSite=strict/);
  expect(response.headers.get("set-cookie")).not.toMatch(
    /reviewer-token|fixture-refresh/,
  );
  expect(openSession(sealSession(s), s.handle, 0)).toEqual(s);
  vi.stubEnv("REVIEW_SESSION_ENCRYPTION_KEY", "");
  expect(() => sealSession(s)).toThrow();
});
it("rejects tampering, expired sessions and wrong cookie bindings", async () => {
  const s = sample();
  const sealed = sealSession(s);
  expect(openSession(sealed.slice(0, -4) + "aaaa", s.handle, 0)).toBeNull();
  expect(openSession(sealed, "b".repeat(32), 0)).toBeNull();
  expect(openSession(sealed, s.handle, 1)).toBeNull();
  seed(sample({ started: Date.now() - 8 * 60 * 60 * 1000 - 1 }));
  expect(await readReviewerSession()).toBeNull();
  jar.clear();
  seed(sample({ elevated: false, started: Date.now() - 10 * 60 * 1000 - 1 }));
  expect(await readReviewerSession()).toBeNull();
});
it("never falls back to an older cookie generation after tampering", async () => {
  const s = seed();
  jar.set(`${reviewerCookie()}-${s.handle}-1`, "invalid");
  expect(await readReviewerSession()).toBeNull();
});
it("a late response cannot clear a replacement login or newer generation", async () => {
  const old = seed();
  const response = NextResponse.json({});
  const next = { ...old, revision: 1 };
  await writeReviewerSession(response, next);
  accept(response);
  const replacement = seed(sample({ handle: "b".repeat(32) }));
  const late = NextResponse.json({});
  await clearReviewerSession(late, old);
  accept(late);
  expect(await readReviewerSession()).toEqual(replacement);
  jar.set(reviewerCookie(), old.handle);
  expect((await readReviewerSession())?.revision).toBe(1);
});
it("password login creates a restricted encrypted session and redirects to MFA", async () => {
  mocks.claims.mockResolvedValue(claims("aal1"));
  const response = await login(loginReq());
  expect(response.headers.get("location")).toBe(
    "https://web.test/admin/verifications/mfa",
  );
  expect(response.headers.get("set-cookie")).not.toMatch(
    /reviewer-token|fixture-refresh/,
  );
  expect(await response.text()).not.toContain("reviewer-token");
  accept(response);
  expect((await readReviewerSession())?.elevated).toBe(false);
});
it("logout clears only the bound authentication cookies and checks provider failure", async () => {
  seed();
  mocks.fetch.mockResolvedValue(new Response(null, { status: 503 }));
  const response = await logout(logoutReq());
  expect(response.headers.get("location")).toContain("logout_warning=1");
  expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  accept(response);
  expect(await readReviewerSession()).toBeNull();
  expect(mocks.fetch.mock.calls[0][0]).toContain("/auth/v1/logout?scope=local");
});
it("logout cannot terminate a replacement account from a stale form", async () => {
  const old = seed();
  seed(sample({ handle: "b".repeat(32) }));
  expect((await logout(logoutReq(sessionContext(old)))).status).toBe(409);
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it("MFA status exposes only local factor choices and cannot grant AAL1 review access", async () => {
  seed(sample({ elevated: false }));
  mocks.claims.mockResolvedValue(claims("aal1"));
  const res = await mfa(req("mfa/action", { action: "status" }));
  expect(await res.json()).toEqual({
    next: "mfa",
    factors: [{ choice: "0", label: "Authenticator 1" }],
    setup: false,
    pending: false,
  });
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it("enrollment discards only owned unverified TOTP factors and returns protected QR setup", async () => {
  seed(sample({ elevated: false }));
  mocks.claims.mockResolvedValue(claims("aal1"));
  mocks.factors.mockResolvedValue({
    data: { all: [{ id: sid, factor_type: "totp", status: "unverified" }] },
    error: null,
  });
  const res = await mfa(req("mfa/action", { action: "enroll" }));
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toContain("no-store");
  const data = await res.json();
  expect(data.qr).toMatch(/^data:image\/svg\+xml;base64,/);
  expect(data.access_token).toBeUndefined();
  expect(mocks.unenroll).toHaveBeenCalledExactlyOnceWith({ factorId: sid });
  accept(res);
  expect((await readReviewerSession())?.enrollment).toBe(sid);
});
it("existing verified MFA cannot be replaced from an AAL1 enrollment request", async () => {
  seed(sample({ elevated: false }));
  mocks.claims.mockResolvedValue(claims("aal1"));
  expect((await mfa(req("mfa/action", { action: "enroll" }))).status).toBe(400);
  expect(mocks.enroll).not.toHaveBeenCalled();
  expect(mocks.unenroll).not.toHaveBeenCalled();
});
it.each([
  [406128, 200],
  [1048577, 503],
])(
  "bounds genuine-provider QR size %s without rejecting supported SVGs",
  async (size, status) => {
    seed(sample({ elevated: false }));
    mocks.claims.mockResolvedValue(claims("aal1"));
    mocks.factors.mockResolvedValue({ data: { all: [] }, error: null });
    mocks.enroll.mockResolvedValue({
      data: {
        id: sid,
        type: "totp",
        totp: {
          secret: "JBSWY3DPEHPK3PXP",
          qr_code:
            "data:image/svg+xml;utf-8,<svg>" + " ".repeat(size) + "</svg>",
        },
      },
      error: null,
    });
    const res = await mfa(req("mfa/action", { action: "enroll" }));
    expect(res.status).toBe(status);
    expect(res.headers.get("cache-control")).toContain("no-store");
  },
);
it.each(["mfa_verification_failed", "mfa_challenge_expired"])(
  "invalid/expired code %s stays neutral with no elevated cookie",
  async (code) => {
    seed(sample({ elevated: false }));
    mocks.claims.mockResolvedValue(claims("aal1"));
    mocks.verify.mockResolvedValue({
      data: null,
      error: { status: 400, code, message: "private-code-or-secret" },
    });
    const res = await mfa(
      req("mfa/action", { action: "verify", code: "123456" }),
    );
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("private-code-or-secret");
    expect(res.headers.get("set-cookie")).toBeNull();
  },
);
it("rejects arbitrary factor identifiers, AAL flags and malformed verification codes", async () => {
  seed(sample({ elevated: false }));
  mocks.claims.mockResolvedValue(claims("aal1"));
  for (const body of [
    { action: "verify", code: "123" },
    { action: "verify", code: "123456", factorId: sid },
    { action: "verify", code: "123456", aal: "aal2" },
  ])
    expect((await mfa(req("mfa/action", body))).status).toBe(400);
  expect(mocks.verify).not.toHaveBeenCalled();
});
it("valid MFA requires verified AAL2 and backend authorization before success", async () => {
  seed(sample({ elevated: false }));
  mocks.claims.mockImplementation(async (token) =>
    claims(token === "elevated-token" ? "aal2" : "aal1"),
  );
  const res = await mfa(
    req("mfa/action", { action: "verify", code: "123456" }),
  );
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ next: "review" });
  accept(res);
  expect((await readReviewerSession())?.elevated).toBe(true);
  expect(mocks.fetch.mock.calls[0][1].headers.Authorization).toBe(
    "Bearer elevated-token",
  );
});
it("successful MFA rotation survives an authorization outage without exposing data", async () => {
  seed(sample({ elevated: false }));
  mocks.claims.mockImplementation(async (token) =>
    claims(token === "elevated-token" ? "aal2" : "aal1"),
  );
  mocks.fetch.mockResolvedValue(
    Response.json({ private: "provider-detail" }, { status: 503 }),
  );
  const res = await mfa(
    req("mfa/action", { action: "verify", code: "123456" }),
  );
  expect(res.status).toBe(503);
  accept(res);
  expect((await readReviewerSession())?.access).toBe("elevated-token");
  expect(await res.text()).not.toMatch(/elevated-token|provider-detail/);
});
it("concurrent near-expiry refreshes single-flight and preserve the current session identity", async () => {
  seed(sample({ expires: Math.floor(Date.now() / 1000) + 20 }));
  let complete!: (data: unknown) => void;
  mocks.refresh.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const first = refresh(req("session/refresh", {})),
    second = refresh(req("session/refresh", {}));
  await vi.waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
  complete({
    data: {
      session: {
        access_token: "refreshed-token",
        refresh_token: "refreshed-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      },
    },
    error: null,
  });
  const replies = await Promise.all([first, second]);
  expect(replies.map((r) => r.status)).toEqual([200, 200]);
  replies.forEach(accept);
  expect((await readReviewerSession())?.access).toBe("refreshed-token");
  expect((await readReviewerSession())?.handle).toBe("a".repeat(32));
});
it("revoked refresh token fails closed and removes its own authentication envelope", async () => {
  seed(sample({ expires: 1 }));
  mocks.refresh.mockResolvedValue({
    data: { session: null },
    error: { status: 400, name: "AuthSessionMissingError" },
  });
  const res = await refresh(req("session/refresh", {}));
  expect(res.status).toBe(401);
  accept(res);
  expect(await readReviewerSession()).toBeNull();
});
it("freshness checks do not rotate a valid token unnecessarily", async () => {
  seed();
  const res = await refresh(req("session/refresh", {}));
  expect(res.status).toBe(200);
  expect(mocks.refresh).not.toHaveBeenCalled();
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it.each([
  [{ name: "AuthInvalidJwtError", status: 400 }, 401],
  [{ name: "AuthRetryableFetchError", status: 0 }, 503],
] as const)(
  "separates invalid JWTs from claims-service failures (%s)",
  async (error, status) => {
    seed();
    mocks.claims.mockResolvedValue({ data: null, error });
    const res = await review(reviewReq({ action: "list" }));
    expect(res.status).toBe(status);
    expect(mocks.fetch).not.toHaveBeenCalled();
  },
);
it("MFA session restoration outage stays retryable and never becomes a credentials error", async () => {
  seed(sample({ elevated: false }));
  mocks.claims.mockResolvedValue(claims("aal1"));
  mocks.restore.mockResolvedValue({
    error: { name: "AuthRetryableFetchError", status: 0 },
  });
  const res = await mfa(req("mfa/action", { action: "status" }));
  expect(res.status).toBe(503);
  expect(res.headers.get("set-cookie")).toBeNull();
  expect((await res.json()).code).toBe("reviewer_authorization_unavailable");
});

it.each([200, 401, 403, 404, 503])(
  "account switching attempts old provider revocation and reports an unconfirmed result (%s)",
  async (status) => {
    const old = seed();
    mocks.claims.mockResolvedValue(claims("aal1"));
    mocks.fetch.mockResolvedValue(new Response(null, { status }));
    const res = await login(loginReq());
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toContain(
      status !== 200 ? "logout_warning=1" : "/mfa",
    );
    expect(mocks.fetch.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer " + old.access,
    );
    accept(res);
    expect((await readReviewerSession())?.handle).not.toBe(old.handle);
    expect((await readReviewerSession())?.elevated).toBe(false);
  },
);

it.each([401, 403, 404])(
  "logout HTTP %s does not claim that refresh-session revocation succeeded",
  async (status) => {
    seed();
    mocks.fetch.mockResolvedValue(new Response(null, { status }));
    const res = await logout(logoutReq());
    expect(res.headers.get("location")).toContain("logout_warning=1");
    accept(res);
    expect(await readReviewerSession()).toBeNull();
  },
);

it.each([429, 503] as const)(
  "shared admission %s prevents login, MFA and refresh Auth work without clearing a valid session",
  async (status) => {
    vi.mocked(consumeAdmission).mockRejectedValue(
      new BudgetFailure(status, status === 429 ? 20 : undefined),
    );
    const loginResult = await login(loginReq());
    expect(loginResult.status).toBe(status);
    expect(loginResult.headers.get("content-type")).toContain("text/html");
    expect(mocks.signin).not.toHaveBeenCalled();
    seed();
    for (const [handler, path, body] of [
      [mfa, "mfa/action", { action: "status" }],
      [refresh, "session/refresh", {}],
    ] as const) {
      const result = await handler(req(path, body));
      expect(result.status).toBe(status);
      expect(result.headers.get("set-cookie")).toBeNull();
      expect(mocks.claims).not.toHaveBeenCalled();
      expect(mocks.refresh).not.toHaveBeenCalled();
      if (status === 429) expect(result.headers.get("retry-after")).toBe("20");
    }
  },
);
