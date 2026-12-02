import "server-only";
import { createHash } from "node:crypto";
// Coarse per-process parsing guard. SQL budgets authorize actual operations.
export function createLoginLimiter(
  now = Date.now,
  limits = { client: 5, global: 30 },
) {
  const entries = new Map<string, { count: number; expires: number }>();
  let global = { count: 0, expires: 0 };
  return (headers: Headers) => {
    const time = now();
    for (const [key, bucket] of entries)
      if (bucket.expires <= time) entries.delete(key);
    if (global.expires <= time)
      global = { count: 0, expires: time + 15 * 60 * 1000 };
    if (++global.count > limits.global) return false;
    // Trust the platform-overwritten header only on Vercel. Never retain raw IPs.
    const client =
      process.env.VERCEL === "1"
        ? (headers.get("x-vercel-forwarded-for") || "unknown")
            .split(",")[0]
            .trim()
            .slice(0, 64)
        : "local";
    const key = createHash("sha256").update(client).digest("hex");
    if (!entries.has(key) && entries.size >= 1000) return false;
    const bucket = entries.get(key) || {
      count: 0,
      expires: time + 15 * 60 * 1000,
    };
    bucket.count++;
    entries.set(key, bucket);
    return bucket.count <= limits.client;
  };
}
// Coarse parsing protection; actual login attempts have a shared SQL budget.
export const allowLoginAttempt = createLoginLimiter(Date.now, {
  client: 60,
  global: 600,
});
