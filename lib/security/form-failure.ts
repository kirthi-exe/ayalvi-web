import "server-only";
import { NextResponse } from "next/server";
import { BudgetFailure } from "./budget";
import { retryMessage } from "./retry";
export function formFailure(
  error: unknown,
  login: "/admin/login" | "/admin/verifications/login",
) {
  const throttled =
    error instanceof BudgetFailure && error.status === 429 && error.retryAfter;
  const message = throttled
    ? retryMessage(throttled)
    : "Sign in is temporarily unavailable. Please try again later.";
  const response = new NextResponse(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AYALVI | Sign in</title><main><p>AYALVI</p><h1>Sign in is temporarily unavailable.</h1><p role="status">${message}</p><a href="${login}">Return to sign in</a></main></html>`,
    {
      status: throttled ? 429 : 503,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
  if (throttled) response.headers.set("Retry-After", String(throttled));
  return response;
}
