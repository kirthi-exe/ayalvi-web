"use client";
import { retryMessage, retrySeconds } from "@/lib/security/retry";
export class ReviewerRequestFailure extends Error {
  constructor(
    public status: number,
    public code?: string,
    public safeMessage?: string,
    public retryAfter?: number,
  ) {
    super("Reviewer request unavailable");
  }
}
let pending: Promise<unknown> = Promise.resolve();
const backoff = new Map<string, number>();
export async function reviewerLock<T>(operation: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks)
    return navigator.locks.request("ayalvi-reviewer-mutation", operation);
  const next = pending.then(operation, operation);
  pending = next.catch(() => undefined);
  return next;
}
export function invalidateReviewerTabs() {
  window.dispatchEvent(new Event("ayalvi-reviewer-invalidate"));
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel("ayalvi-reviewer-session");
    channel.postMessage("invalidate");
    channel.close();
  }
}
async function send(path: string, body: object, context: string) {
  const operation = `${path}:${"action" in body && typeof body.action === "string" ? body.action : ""}`;
  const remaining = Math.ceil(
    ((backoff.get(operation) ?? 0) - Date.now()) / 1000,
  );
  if (remaining > 0)
    throw new ReviewerRequestFailure(
      429,
      "rate_limited",
      retryMessage(remaining),
      remaining,
    );
  const started = Date.now();
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Reviewer-Context": context,
    },
    body: JSON.stringify(body),
    cache: "no-store",
    credentials: "same-origin",
    signal: AbortSignal.timeout(25000),
  });
  let data: Record<string, unknown> = {};
  try {
    data = await response.json();
  } catch {
    /* Preserve status handling for an empty failure response. */
  }
  if (response.status === 429) {
    const retry = retrySeconds(response.headers.get("Retry-After"));
    if (retry) backoff.set(operation, Date.now() + retry * 1000);
    throw new ReviewerRequestFailure(
      429,
      "rate_limited",
      retry ? retryMessage(retry) : "Please wait before trying again.",
      retry,
    );
  }
  if (!response.ok)
    throw new ReviewerRequestFailure(
      response.status,
      typeof data.code === "string" ? data.code : undefined,
      typeof data.message === "string" ? data.message : undefined,
    );
  if (
    path === "/admin/verifications/review" &&
    "action" in body &&
    body.action === "get" &&
    typeof data.expires_in_seconds === "number"
  ) {
    const remaining =
      data.expires_in_seconds - Math.ceil((Date.now() - started) / 1000);
    if (remaining <= 0) throw new ReviewerRequestFailure(409);
    data.expires_in_seconds = remaining;
  }
  return data;
}
export async function reviewerRequest<T>(
  path: string,
  body: object,
  context: string,
): Promise<T> {
  return reviewerLock(async () => {
    try {
      return (await send(path, body, context)) as T;
    } catch (error) {
      if (
        error instanceof ReviewerRequestFailure &&
        error.code === "reviewer_refresh_required"
      ) {
        await send("/admin/verifications/session/refresh", {}, context);
        return (await send(path, body, context)) as T;
      }
      throw error;
    }
  });
}
