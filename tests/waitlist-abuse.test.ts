// @vitest-environment node
import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { verifyAbuseProtection } from "@/lib/validation/abuse";
it("waitlist has a bounded non-membership-dependent budget", async () => {
  const r = new Request("https://example.test");
  const results = [];
  for (let i = 0; i < 6; i++) results.push(await verifyAbuseProtection(r));
  expect(results).toEqual([true, true, true, true, true, false]);
});
