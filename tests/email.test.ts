// @vitest-environment node
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { createDecipheriv, createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { protectedProof } from "@/lib/email/proof";
const m = vi.hoisted(() => ({ insert: vi.fn() }));
vi.mock("@/lib/supabase/waitlist", () => ({ insertEntry: m.insert }));
vi.mock("@/lib/validation/abuse", () => ({
  verifyAbuseProtection: async () => true,
}));
vi.mock("@/lib/legal/collection", () => ({
  waitlistCollectionEnabled: () => true,
}));
import { POST } from "@/app/api/waitlist/route";
const key = Buffer.alloc(32, 9).toString("base64url");
beforeEach(() => {
  m.insert.mockReset().mockResolvedValue({ code: undefined });
  vi.stubEnv(
    "WAITLIST_EMAIL_TOKEN_KEYS_JSON",
    JSON.stringify({ current: key }),
  );
  vi.stubEnv("WAITLIST_EMAIL_TOKEN_KEY_ID", "current");
});
afterEach(() => vi.unstubAllEnvs());
const entry = {
  email: " Test@Example.invalid ",
  city_region: "Local synthetic",
  gender: "Woman",
  interested_in: "Men",
  is_18_plus: true,
};
const request = (payload: unknown) =>
  new Request("https://website.example.invalid/api/waitlist", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
it("new and normalized duplicate registration receipts reveal neither ownership nor delivery", async () => {
  for (const email of [
    entry.email,
    "test@example.invalid",
    " TEST@EXAMPLE.INVALID ",
  ]) {
    const response = await POST(request({ ...entry, email }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
  }
  expect(
    m.insert.mock.calls.every(
      ([value]) => value.email === "test@example.invalid",
    ),
  ).toBe(true);
});
it("database failure cannot produce a receipt claiming mail was sent", async () => {
  m.insert.mockRejectedValue(Error("private connection details"));
  const response = await POST(request(entry));
  expect(response.status).toBe(503);
  expect(await response.text()).not.toMatch(/private|sent|delivered|referral/i);
});
it.each(["unsubscribe", "delete"] as const)(
  "protects %s proof in the exact backend AES-GCM format",
  (purpose) => {
    const proof = protectedProof(purpose);
    expect(proof).toEqual({
      token_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      token_envelope: expect.stringMatching(
        /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{79}$/,
      ),
      key_id: "current",
    });
    const [, iv, data] = proof.token_envelope.split("."),
      ciphertext = Buffer.from(data, "base64url");
    const decrypt = (p: string, h: string) => {
      const cipher = createDecipheriv(
        "aes-256-gcm",
        Buffer.from(key, "base64url"),
        Buffer.from(iv, "base64url"),
      );
      cipher.setAAD(Buffer.from(`ayalvi-mail-proof:v1:${p}:${h}`));
      cipher.setAuthTag(ciphertext.subarray(-16));
      return Buffer.concat([
        cipher.update(ciphertext.subarray(0, -16)),
        cipher.final(),
      ]).toString("utf8");
    };
    const token = decrypt(purpose, proof.token_hash);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(createHash("sha256").update(token).digest("hex")).toBe(
      proof.token_hash,
    );
    expect(JSON.stringify(proof)).not.toContain(token);
    expect(() =>
      decrypt(
        purpose === "delete" ? "unsubscribe" : "delete",
        proof.token_hash,
      ),
    ).toThrow();
    expect(() => decrypt(purpose, "0".repeat(64))).toThrow();
    expect(protectedProof(purpose).token_envelope).not.toBe(
      proof.token_envelope,
    );
  },
);
it.each([
  "",
  "not-json",
  "[]",
  "null",
  '{"current":"short"}',
  '{"other":"short"}',
])("invalid keyring fails without any sensitive detail (%#)", (keys) => {
  vi.stubEnv("WAITLIST_EMAIL_TOKEN_KEYS_JSON", keys);
  expect(() => protectedProof("delete")).toThrow(
    "Privacy workflow unavailable",
  );
});
it("website runtime has no broad credential, worker identity or direct email provider path", () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`],
    );
  for (const file of [...walk("lib"), ...walk("app")].filter((p) =>
    /\.tsx?$/.test(p),
  )) {
    expect(readFileSync(file, "utf8"), file).not.toMatch(
      /SUPABASE_SECRET_KEY|process\.env\.SUPABASE_URL|RESEND_API_KEY|from ["']resend["']|WAITLIST_EMAIL_WORKER_DATABASE_URL|ayalvi_mail_worker/,
    );
  }
  expect(readFileSync("app/api/waitlist/privacy/route.ts", "utf8")).not.toMatch(
    /after\(|sendPrivacyProof/,
  );
  expect(
    JSON.parse(readFileSync("package.json", "utf8")).dependencies.resend,
  ).toBeUndefined();
});
