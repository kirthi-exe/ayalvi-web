// @vitest-environment node
import { it, expect, vi, beforeEach, afterEach } from "vitest";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  send: vi.fn(),
  tasks: [] as (() => Promise<void>)[],
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ rpc: m.rpc }),
}));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: m.send };
  },
}));
vi.mock("next/server", () => ({
  after: (f: () => Promise<void>) => m.tasks.push(f),
}));
vi.mock("@/lib/validation/abuse", () => ({
  verifyAbuseProtection: vi.fn(async () => true),
}));
import { POST } from "@/app/api/waitlist/privacy/route";
import { verifyAbuseProtection } from "@/lib/validation/abuse";
import { sendPrivacyProof } from "@/lib/email/waitlist-privacy";
import { consumeProof } from "@/lib/supabase/waitlist-privacy";
const request = (body: unknown) =>
  new Request("https://ayalvi.example/api/waitlist/privacy", {
    method: "POST",
    headers: {
      origin: "https://ayalvi.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
beforeEach(() => {
  m.rpc.mockReset();
  m.send.mockReset().mockResolvedValue({ data: { id: "mock" }, error: null });
  m.tasks.length = 0;
  vi.mocked(verifyAbuseProtection).mockResolvedValue(true);
  vi.stubEnv("SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("SUPABASE_SECRET_KEY", "mock-only");
  vi.stubEnv("WAITLIST_PRIVACY_EMAIL_ENABLED", "true");
  vi.stubEnv("RESEND_API_KEY", "mock-only");
  vi.stubEnv("WAITLIST_FROM_EMAIL", "sender@example.test");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://ayalvi.example");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
it("existing, absent and mailbox-throttled requests have identical receipts after shared admission", async () => {
  const results = [];
  for (const exists of [true, false, false]) {
    m.rpc.mockResolvedValueOnce({ data: exists, error: null });
    const r = await POST(
      request({
        action: "request",
        purpose: "unsubscribe",
        email: "person@example.test",
      }),
    );
    results.push([r.status, await r.text()]);
    expect(m.rpc).toHaveBeenCalledTimes(results.length);
    for (const task of m.tasks.splice(0)) await task();
  }
  expect(results[0]).toEqual(results[1]);
  expect(results[1]).toEqual(results[2]);
  expect(m.send).toHaveBeenCalledTimes(1);
  const body = m.rpc.mock.calls[0][1];
  expect(body.requested_hash).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(results)).not.toContain(body.requested_hash);
  const text = m.send.mock.calls[0][0].text;
  expect(text).toContain("/waitlist/privacy#token=");
  expect(text).not.toContain("?token=");
});
it("confirmation sends only the hash and purpose to the service RPC", async () => {
  m.rpc.mockResolvedValue({ error: null });
  await consumeProof("x".repeat(43), "delete");
  expect(m.rpc.mock.calls[0][0]).toBe("consume_waitlist_mailbox_proof");
  expect(m.rpc.mock.calls[0][1]).toEqual({
    requested_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    requested_purpose: "delete",
    p_subject_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(JSON.stringify(m.rpc.mock.calls)).not.toContain("x".repeat(43));
});
it("no GET action exists, malformed and cross-origin confirmations cannot consume", async () => {
  const r = request({
    action: "confirm",
    purpose: "delete",
    token: "x".repeat(43),
  });
  r.headers.set("origin", "https://foreign.test");
  expect((await POST(r)).status).toBe(403);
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
  expect(m.rpc).not.toHaveBeenCalled();
});
it("body limits, rate budget and default-off prevent work", async () => {
  expect((await POST(request({ padding: "x".repeat(2000) }))).status).toBe(413);
  vi.mocked(verifyAbuseProtection).mockResolvedValue(false);
  expect(
    (
      await POST(
        request({
          action: "request",
          purpose: "delete",
          email: "person@example.test",
        }),
      )
    ).status,
  ).toBe(429);
  vi.stubEnv("WAITLIST_PRIVACY_EMAIL_ENABLED", "");
  expect((await POST(request({}))).status).toBe(503);
  await sendPrivacyProof("person@example.test", "x".repeat(43), "delete");
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.send).not.toHaveBeenCalled();
});
it("provider errors are not logged verbatim", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  m.send.mockRejectedValue(Error("private-token-and-address"));
  await sendPrivacyProof("person@example.test", "x".repeat(43), "delete");
  expect(log).toHaveBeenCalledWith("waitlist_privacy: delivery_failed");
  expect(JSON.stringify(log.mock.calls)).not.toContain("private-token");
});

it("malformed JSON is a safe client error and performs no proof work", async () => {
  const response = await POST(
    new Request("https://ayalvi.example/api/waitlist/privacy", {
      method: "POST",
      headers: {
        origin: "https://ayalvi.example",
        "content-type": "application/json",
      },
      body: "{",
    }),
  );
  expect(response.status).toBe(400);
  expect(m.rpc).not.toHaveBeenCalled();
});
