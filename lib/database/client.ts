import "server-only";
import postgres from "postgres";
import { createHash } from "node:crypto";
type Identity = "public" | "admin";
type Pools = Map<
  Identity,
  { fingerprint: string; sql: ReturnType<typeof postgres> }
>;
// Next can load the adapter in more than one route/module graph in one process.
// Share the bound across those graphs rather than opening one pool per bundle.
const runtime = globalThis as typeof globalThis & {
  __ayalviWebsitePools?: Pools;
};
const clients = (runtime.__ayalviWebsitePools ??= new Map());
export function connectionConfig(identity: Identity) {
  const value =
    process.env[
      identity === "public"
        ? "WEBSITE_PUBLIC_DATABASE_URL"
        : "WEBSITE_ADMIN_DATABASE_URL"
    ] ?? "";
  const ca = process.env.WEBSITE_DATABASE_CA_PEM ?? "";
  try {
    const url = new URL(value);
    const username = decodeURIComponent(url.username);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !new RegExp(`^ayalvi_web_${identity}(?:\\.[A-Za-z0-9_-]+)?$`).test(
        username,
      ) ||
      !url.password ||
      !url.hostname ||
      url.pathname !== "/postgres" ||
      url.search ||
      url.hash ||
      !ca.includes("-----BEGIN CERTIFICATE-----")
    )
      throw Error();
    return {
      value,
      options: {
        max: 1,
        prepare: false,
        max_pipeline: 1,
        query_timeout: 10,
        connect_timeout: 5,
        idle_timeout: 10,
        max_lifetime: 300,
        ssl: { rejectUnauthorized: true, ca, servername: url.hostname },
        onnotice: () => {},
      },
      fingerprint: createHash("sha256")
        .update(value)
        .update("\0")
        .update(ca)
        .digest("hex"),
    };
  } catch {
    throw Error("Database configuration unavailable");
  }
}
export function database(identity: Identity) {
  const config = connectionConfig(identity);
  const cached = clients.get(identity);
  if (cached?.fingerprint === config.fingerprint) return cached.sql;
  // Close the old warm pool on rotation without exposing shutdown diagnostics.
  if (cached) void cached.sql.end({ timeout: 1 }).catch(() => {});
  const sql = postgres(config.value, config.options);
  clients.set(identity, { fingerprint: config.fingerprint, sql });
  return sql;
}
