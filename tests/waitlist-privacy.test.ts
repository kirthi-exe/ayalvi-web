// @vitest-environment node
import { it, expect, vi, beforeEach, afterEach } from "vitest";
const m = vi.hoisted(() => ({ query: vi.fn(), database: vi.fn() }));
vi.mock("@/lib/database/client", () => ({ database: m.database }));
vi.mock("@/lib/validation/abuse", () => ({
  verifyAbuseProtection: vi.fn(async () => true),
}));
import { POST } from "@/app/api/waitlist/privacy/route";
import { consumeProof } from "@/lib/supabase/waitlist-privacy";
import { verifyAbuseProtection } from "@/lib/validation/abuse";
const request = (body: unknown) =>
  new Request("https://website.example.invalid/api/waitlist/privacy", {
    method: "POST",
    headers: {
      origin: "https://website.example.invalid",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
beforeEach(() => {
  m.query.mockReset().mockResolvedValue([{ result: { status: "received" } }]);
  m.database
    .mockReset()
    .mockReturnValue(Object.assign(m.query, { json: (x: unknown) => x }));
  vi.stubEnv("WAITLIST_PRIVACY_EMAIL_ENABLED", "true");
  vi.stubEnv("WAITLIST_EMAIL_TOKEN_KEY_ID", "current");
  vi.stubEnv(
    "WAITLIST_EMAIL_TOKEN_KEYS_JSON",
    JSON.stringify({ current: Buffer.alloc(32, 9).toString("base64url") }),
  );
  vi.mocked(verifyAbuseProtection).mockResolvedValue(true);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
it("existing, absent and mailbox-throttled requests return identical neutral receipts", async () => {
  const receipts = [];
  for (const email of [
    " Person@Example.invalid ",
    "absent@example.invalid",
    "person@example.invalid",
  ]) {
    const response = await POST(
      request({ action: "request", purpose: "unsubscribe", email }),
    );
    receipts.push([response.status, await response.text()]);
  }
  expect(receipts[0]).toEqual(receipts[1]);
  expect(receipts[1]).toEqual(receipts[2]);
  expect(m.database).toHaveBeenCalledWith("public");
  expect(m.query).toHaveBeenCalledTimes(3);
  const [, payload, subject] = m.query.mock.calls[0];
  expect(payload.email).toBe("person@example.invalid");
  expect(Object.keys(payload).sort()).toEqual([
    "email",
    "key_id",
    "purpose",
    "token_envelope",
    "token_hash",
  ]);
  expect(payload.token_hash).toMatch(/^[a-f0-9]{64}$/);
  expect(subject).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(receipts)).not.toMatch(
    /token|referral|duplicate|sent|delivered/,
  );
});
it("confirmation sends only purpose and token hash through the restricted bridge", async () => {
  await consumeProof("x".repeat(43), "delete");
  const [sql, purpose, hash, subject] = m.query.mock.calls[0];
  expect(sql.join("?")).toContain("website_private.consume_proof");
  expect(purpose).toBe("delete");
  expect(hash).toMatch(/^[a-f0-9]{64}$/);
  expect(subject).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(m.query.mock.calls)).not.toContain("x".repeat(43));
});
it("cross-origin, invalid, oversized, malformed and disabled requests perform no SQL", async () => {
  const cross = request({
    action: "confirm",
    purpose: "delete",
    token: "x".repeat(43),
  });
  cross.headers.set("origin", "https://foreign.example.invalid");
  expect((await POST(cross)).status).toBe(403);
  expect(
    (
      await POST(
        request({
          action: "confirm",
          purpose: "approve",
          token: "x".repeat(43),
        }),
      )
    ).status,
  ).toBe(400);
  expect((await POST(request({ padding: "x".repeat(2000) }))).status).toBe(413);
  const malformed = request({});
  Object.defineProperty(malformed, "body", {
    value: new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode("{"));
        c.close();
      },
    }),
  });
  expect((await POST(malformed)).status).toBe(400);
  vi.stubEnv("WAITLIST_PRIVACY_EMAIL_ENABLED", "");
  expect((await POST(request({}))).status).toBe(503);
  expect(m.query).not.toHaveBeenCalled();
});
it("independent abuse denial prevents enqueueing", async () => {
  vi.mocked(verifyAbuseProtection).mockResolvedValue(false);
  expect(
    (
      await POST(
        request({
          action: "request",
          purpose: "delete",
          email: "person@example.invalid",
        }),
      )
    ).status,
  ).toBe(429);
  expect(m.query).not.toHaveBeenCalled();
});
it("raw SQL/connection failures and malformed receipts remain generic", async () => {
  for (const result of [null, { status: "received", exists: true }]) {
    m.query.mockResolvedValue([{ result }]);
    expect(
      (
        await POST(
          request({
            action: "request",
            purpose: "delete",
            email: "person@example.invalid",
          }),
        )
      ).status,
    ).toBe(503);
  }
  m.query.mockRejectedValue({
    code: "XX000",
    message: "private SQL credentials",
  });
  const response = await POST(
    request({
      action: "request",
      purpose: "delete",
      email: "person@example.invalid",
    }),
  );
  expect(response.status).toBe(503);
  expect(await response.text()).toBe('{"received":true}');
});
it("missing proof encryption configuration fails closed before issuing a proof", async () => {
  vi.stubEnv("WAITLIST_EMAIL_TOKEN_KEYS_JSON", "");
  expect(
    (
      await POST(
        request({
          action: "request",
          purpose: "delete",
          email: "person@example.invalid",
        }),
      )
    ).status,
  ).toBe(503);
  expect(m.query).not.toHaveBeenCalled();
});
