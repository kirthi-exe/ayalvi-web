import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { database } from "../database/client";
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
export function rpcFailure(error: unknown): BudgetFailure {
  const failure =
    error && typeof error === "object"
      ? (error as { code?: string; message?: string })
      : {};
  if (
    failure.code === "PGRST" &&
    typeof failure.message === "string" &&
    failure.message.length <= 2048
  ) {
    try {
      const body = JSON.parse(failure.message);
      if (
        body?.code !== "rate_limited" ||
        typeof body.details !== "string" ||
        body.details.length > 1024
      )
        return new BudgetFailure(503);
      const value = JSON.parse(body.details).retry_after_seconds;
      const retry = Number.isInteger(value)
        ? retrySeconds(String(value))
        : undefined;
      if (retry) return new BudgetFailure(429, retry);
    } catch {
      /* Never forward provider details. */
    }
  }
  return new BudgetFailure(503, undefined, failure.code === "PT503");
}
export async function consumeAdmission(operation: Admission, headers: Headers) {
  try {
    const sql = database("admin");
    const body = (
      await sql`select website_private.admit(${operation},${budgetSubject(operation, headers)}) as result`
    )[0]?.result;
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
