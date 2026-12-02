// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  budgetSubject,
  consumeAdmission,
  rpcFailure,
} from "@/lib/security/budget";
import { backendFailure } from "@/lib/reviewer/failure";
import { retrySeconds } from "@/lib/security/retry";

beforeEach(() => {
  vi.stubEnv(
    "WEBSITE_RATE_LIMIT_HMAC_KEY",
    Buffer.alloc(32, 7).toString("base64url"),
  );
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:3101");
  vi.stubEnv("SUPABASE_SECRET_KEY", "synthetic-only");
  vi.stubEnv("VERCEL", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("ignores every caller-selected attribution off the trusted platform", () => {
  const clean = budgetSubject("reviewer_login", new Headers(), 900001);
  const forged = new Headers({
    "x-forwarded-for": "192.0.2.1",
    "x-real-ip": "192.0.2.2",
    "x-vercel-forwarded-for": "192.0.2.3",
    "x-subject-hash": "a".repeat(64),
  });
  expect(budgetSubject("reviewer_login", forged, 900001)).toBe(clean);
  expect(clean).toMatch(/^[a-f0-9]{64}$/);
  expect(budgetSubject("admin_login", forged, 900001)).not.toBe(clean);
  expect(budgetSubject("reviewer_login", forged, 1800000)).not.toBe(clean);
});
it("canonicalizes trusted IPv6 and collapses ambiguous or invalid platform values", () => {
  vi.stubEnv("VERCEL", "1");
  const subject = (ip: string) =>
    budgetSubject(
      "admin_login",
      new Headers({ "x-vercel-forwarded-for": ip }),
      0,
    );
  expect(subject("2001:db8:0:0:0:0:0:1")).toBe(subject("2001:db8::1"));
  const unknown = budgetSubject("admin_login", new Headers(), 0);
  for (const ip of [
    "192.0.2.1, 192.0.2.2",
    "not-an-ip",
    "fe80::1%eth0",
    "192.168.01.1",
  ])
    expect(subject(ip)).toBe(unknown);
  expect(subject("192.0.2.1")).not.toBe(subject("192.0.2.2"));
});
it.each(["", "short", "a".repeat(44), Buffer.alloc(31).toString("base64url")])(
  "fails closed for invalid HMAC configuration (%#)",
  (key) => {
    vi.stubEnv("WEBSITE_RATE_LIMIT_HMAC_KEY", key);
    expect(() => budgetSubject("admin_login", new Headers())).toThrow(
      "Service temporarily unavailable",
    );
  },
);
it("makes exactly one admission request with only the server-derived operation and hash", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      Response.json({ allowed: true, retry_after_seconds: 0 }),
    );
  vi.stubGlobal("fetch", fetcher);
  await consumeAdmission(
    "mfa_verify",
    new Headers({ "x-forwarded-for": "192.0.2.1" }),
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe("http://127.0.0.1:3101/rest/v1/rpc/website_consume_budget");
  expect(JSON.parse(init.body)).toEqual({
    p_operation: "mfa_verify",
    p_subject_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(init).toMatchObject({ cache: "no-store", redirect: "error" });
  expect(init.body).not.toContain("192.0.2.1");
});
it("preserves the shared denial and bounded retry duration", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ allowed: false, retry_after_seconds: 17 }),
      ),
  );
  await expect(
    consumeAdmission("reviewer_login", new Headers()),
  ).rejects.toMatchObject({ status: 429, retryAfter: 17 });
});
it.each([
  { allowed: true, retry_after_seconds: 1 },
  { allowed: false, retry_after_seconds: 0 },
  { allowed: false, retry_after_seconds: 901 },
  { allowed: false, retry_after_seconds: "10" },
  {},
])("fails closed on malformed decisions (%#)", async (body) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body)));
  await expect(
    consumeAdmission("mfa_enroll", new Headers()),
  ).rejects.toMatchObject({ status: 503 });
});
it("never falls back during network or database failure", async () => {
  for (const response of [
    () => Promise.reject(Error("private upstream details")),
    async () => Response.json({ message: "private" }, { status: 500 }),
  ]) {
    const fetcher = vi.fn(response);
    vi.stubGlobal("fetch", fetcher);
    await expect(
      consumeAdmission("admin_login", new Headers()),
    ).rejects.toMatchObject({
      status: 503,
      message: "Service temporarily unavailable",
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});
it("extracts only validated retry details and collection pause markers", async () => {
  expect(
    rpcFailure({
      code: "rate_limited",
      details: '{"retry_after_seconds":25,"private":"ignored"}',
    }),
  ).toMatchObject({ status: 429, retryAfter: 25 });
  expect(
    rpcFailure({
      code: "rate_limited",
      details: '{"retry_after_seconds":"25"}',
    }).status,
  ).toBe(503);
  expect(rpcFailure({ code: "PT503" })).toMatchObject({
    status: 503,
    paused: true,
  });
  const failure = await backendFailure(
    Response.json(
      { code: "rate_limited", message: "private" },
      { status: 429, headers: { "Retry-After": "12" } },
    ),
  );
  expect(failure).toMatchObject({
    status: 429,
    code: "rate_limited",
    retryAfter: 12,
  });
  expect(failure.message).not.toContain("private");
  expect(
    (
      await backendFailure(
        Response.json(
          { code: "rate_limited" },
          { status: 429, headers: { "Retry-After": "9000" } },
        ),
      )
    ).status,
  ).toBe(503);
});
it.each([null, "0", "-1", "1.5", "901", "1\n", "001", "later"])(
  "rejects unsafe Retry-After (%#)",
  (value) => expect(retrySeconds(value)).toBeUndefined(),
);
