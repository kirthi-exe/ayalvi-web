// @vitest-environment node
import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { verifyAbuseProtection } from "@/lib/validation/abuse";
it("waitlist has a bounded non-membership-dependent budget", async () => {
  const r = new Request("https://example.test");
  const results = [];
  for (let i = 0; i < 61; i++) results.push(await verifyAbuseProtection(r));
  expect(results.slice(0, 60).every(Boolean)).toBe(true);
  expect(results[60]).toBe(false);
  expect(await verifyAbuseProtection(r, "mailbox_issue")).toBe(true);
  expect(await verifyAbuseProtection(r, "mailbox_verify")).toBe(true);
});
