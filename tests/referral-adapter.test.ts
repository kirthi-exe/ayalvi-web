// @vitest-environment node
import { it, expect, vi, beforeEach } from "vitest";
const m = vi.hoisted(() => ({ query: vi.fn(), database: vi.fn() }));
vi.mock("@/lib/database/client", () => ({ database: m.database }));
import { insertEntry } from "@/lib/supabase/waitlist";
const entry = {
  email: "test@example.invalid",
  city_region: "Local synthetic",
  gender: "Woman",
  interested_in: "Men",
  is_18_plus: true as const,
};
beforeEach(() => {
  m.query.mockReset();
  m.database.mockReturnValue(
    Object.assign(m.query, { json: (x: unknown) => x }),
  );
});
it("uses only the public SQL bridge and never exposes a code or membership", async () => {
  m.query.mockResolvedValue([{ result: { status: "received" } }]);
  expect(await insertEntry(entry)).toEqual({ code: undefined });
  expect(m.database).toHaveBeenCalledWith("public");
  expect(m.query).toHaveBeenCalledWith(
    expect.any(Array),
    entry,
    expect.stringMatching(/^[a-f0-9]{64}$/),
  );
  expect(m.query.mock.calls[0][0].join("?")).toContain(
    "website_private.submit_waitlist",
  );
});
it("fails closed on raw errors, legacy codes and unexpected receipts", async () => {
  for (const result of [
    "ABCDEF1234",
    null,
    { status: "received", referralCode: "ABCDEF1234" },
  ]) {
    m.query.mockResolvedValue([{ result }]);
    await expect(insertEntry(entry)).rejects.toThrow(
      "Service temporarily unavailable",
    );
  }
  m.query.mockRejectedValue({
    code: "23505",
    message: "private database detail",
  });
  await expect(insertEntry(entry)).rejects.toThrow(
    "Service temporarily unavailable",
  );
});
