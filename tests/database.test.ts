// @vitest-environment node
import { it, expect, vi, beforeEach, afterEach } from "vitest";
const m = vi.hoisted(() => ({
  postgres: vi.fn(),
  end: vi.fn(() => Promise.resolve()),
}));
vi.mock("postgres", () => ({ default: m.postgres }));
import { connectionConfig, database } from "@/lib/database/client";
const ca = "-----BEGIN CERTIFICATE-----\nsynthetic\n-----END CERTIFICATE-----";
beforeEach(() => {
  vi.stubEnv("WEBSITE_DATABASE_CA_PEM", ca);
  vi.stubEnv(
    "WEBSITE_PUBLIC_DATABASE_URL",
    "postgres://ayalvi_web_public.fixture:synthetic@pooler.example.invalid:6543/postgres",
  );
  vi.stubEnv(
    "WEBSITE_ADMIN_DATABASE_URL",
    "postgres://ayalvi_web_admin.fixture:synthetic@pooler.example.invalid:6543/postgres",
  );
  m.postgres.mockReset().mockReturnValue({ end: m.end });
});
afterEach(() => vi.unstubAllEnvs());
it("verifies CA/hostname with bounded transaction-compatible pools", () => {
  const config = connectionConfig("public");
  expect(config.options).toMatchObject({
    max: 1,
    prepare: false,
    max_pipeline: 1,
    query_timeout: 10,
    connect_timeout: 5,
    idle_timeout: 10,
    max_lifetime: 300,
    ssl: { rejectUnauthorized: true, ca, servername: "pooler.example.invalid" },
  });
});
it.each([
  "",
  "postgres://postgres:synthetic@host/postgres",
  "postgres://ayalvi_web_admin:synthetic@host/postgres",
  "postgres://ayalvi_mail_worker:synthetic@host/postgres",
  "postgres://ayalvi_web_public@host/postgres",
  "postgres://ayalvi_web_public:synthetic@host/other",
  "postgres://ayalvi_web_public:synthetic@host/postgres?sslmode=no-verify",
])("invalid public configuration has no fallback (%#)", (value) => {
  vi.stubEnv("WEBSITE_PUBLIC_DATABASE_URL", value);
  expect(() => database("public")).toThrow(
    "Database configuration unavailable",
  );
  expect(m.postgres).not.toHaveBeenCalled();
});
it("missing CA cannot fall back to plaintext", () => {
  vi.stubEnv("WEBSITE_DATABASE_CA_PEM", "");
  expect(() => database("admin")).toThrow("Database configuration unavailable");
  expect(m.postgres).not.toHaveBeenCalled();
});
it("keeps independent warm pools and replaces pools on credential rotation", () => {
  const first = database("public");
  expect(database("public")).toBe(first);
  database("admin");
  expect(m.postgres).toHaveBeenCalledTimes(2);
  vi.stubEnv(
    "WEBSITE_PUBLIC_DATABASE_URL",
    "postgres://ayalvi_web_public.fixture:rotated-synthetic@pooler.example.invalid:6543/postgres",
  );
  database("public");
  expect(m.postgres).toHaveBeenCalledTimes(3);
  expect(m.end).toHaveBeenCalled();
});
it("shares the connection bound across separately loaded server modules", async () => {
  const first = database("public");
  await vi.resetModules();
  const reloaded = await import("@/lib/database/client");
  expect(reloaded.database("public")).toBe(first);
  expect(m.postgres).toHaveBeenCalledTimes(1);
});
