// @vitest-environment node
import { it, expect, vi, beforeEach } from "vitest";
vi.mock("server-only", () => ({}));
const { rpc, createClient } = vi.hoisted(() => ({
  rpc: vi.fn(),
  createClient: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient }));
import { insertEntry } from "@/lib/supabase/waitlist";
const entry = {
  email: "test@example.com",
  city_region: "Zürich",
  gender: "Woman",
  interested_in: "Men",
  is_18_plus: true as const,
};
beforeEach(() => {
  rpc.mockReset();
  createClient.mockReturnValue({ rpc });
  vi.stubEnv("SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-server-key");
  return () => vi.unstubAllEnvs();
});
it("uses only the metered private RPC and discloses no entry or referral information", async () => {
  rpc.mockResolvedValue({ data: { status: "received" }, error: null });
  expect(await insertEntry(entry)).toEqual({ code: undefined });
  expect(rpc).toHaveBeenCalledWith("submit_waitlist_private", {
    p_entry: entry,
    p_subject_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
});
it("rejects raw errors, legacy codes, null and unexpected receipts safely", async () => {
  for (const result of [
    { data: null, error: { code: "23505", message: "private details" } },
    { data: "ABCDEF1234", error: null },
    { data: null, error: null },
    { data: { status: "received", referralCode: "ABCDEF1234" }, error: null },
  ]) {
    rpc.mockResolvedValue(result);
    await expect(insertEntry(entry)).rejects.toThrow(
      "Service temporarily unavailable",
    );
  }
});
