import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { backendFetch } from "../supabase/transport";
import { retrySeconds } from "./retry";

export class BudgetFailure extends Error {
  constructor(
    public status: 429 | 503,
    public retryAfter?: number,
    public paused = false,
  ) {
    super("Service temporarily unavailable");
  }
}
export type Admission =
  | "admin_login"
  | "reviewer_login"
  | "mfa_verify"
  | "mfa_enroll"
  | "mfa_session"
  | "reviewer_refresh";
export type BudgetOperation =
  | Admission
  | "waitlist_register"
  | "mailbox_issue"
  | "mailbox_verify"
  | "admin_read"
  | "admin_write";

export function budgetSubject(
  operation: BudgetOperation,
  headers: Headers,
  now = Date.now(),
) {
  const encoded = process.env.WEBSITE_RATE_LIMIT_HMAC_KEY ?? "";
  const key = Buffer.from(encoded, "base64url");
  if (
    !/^[A-Za-z0-9_-]{43}$/.test(encoded) ||
    key.length !== 32 ||
    key.toString("base64url") !== encoded
  )
    throw new BudgetFailure(503);
  let client = "unknown";
  // This header is authoritative only behind Vercel's overwriting boundary.
  // Off Vercel, all forwarded headers (including this one) are untrusted.
  if (process.env.VERCEL === "1") {
    const raw = headers.get("x-vercel-forwarded-for")?.trim() ?? "";
    if (!raw.includes("%") && isIP(raw))
      client =
        isIP(raw) === 6
          ? new URL(`http://[${raw}]`).hostname.toLowerCase()
          : raw;
  }
  return createHmac("sha256", key)
    .update(
      JSON.stringify([
        "ayalvi-website-budget-v1",
        operation,
        Math.floor(now / 900000),
        client,
      ]),
    )
    .digest("hex");
}
export function rpcFailure(
  error: { code?: string; details?: string } | null,
): BudgetFailure {
  if (error?.code === "rate_limited") {
    try {
      const value = JSON.parse(error.details ?? "{}").retry_after_seconds;
      const retry = Number.isInteger(value)
        ? retrySeconds(String(value))
        : undefined;
      if (retry) return new BudgetFailure(429, retry);
    } catch {
      /* Never forward provider details. */
    }
  }
  return new BudgetFailure(503, undefined, error?.code === "PT503");
}
export async function consumeAdmission(operation: Admission, headers: Headers) {
  try {
    const url = process.env.SUPABASE_URL,
      key = process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) throw new BudgetFailure(503);
    const response = await backendFetch(
      `${url}/rest/v1/rpc/website_consume_budget`,
      {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_operation: operation,
          p_subject_hash: budgetSubject(operation, headers),
        }),
      },
    );
    if (!response.ok) throw new BudgetFailure(503);
    const body = await response.json();
    if (body?.allowed === true && body.retry_after_seconds === 0) return;
    const retry = Number.isInteger(body?.retry_after_seconds)
      ? retrySeconds(String(body.retry_after_seconds))
      : undefined;
    if (body?.allowed === false && retry) throw new BudgetFailure(429, retry);
    throw new BudgetFailure(503);
  } catch (error) {
    throw error instanceof BudgetFailure ? error : new BudgetFailure(503);
  }
}
