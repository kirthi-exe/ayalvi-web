import { NextResponse } from "next/server";
import { clearReviewerSession, type ReviewerSession } from "./session";
import type { ReviewerAccess } from "./auth";
import { ReviewFailure } from "./failure";
import { retryMessage } from "../security/retry";
export function reviewerReply(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
}
export async function reviewerError(
  error: unknown,
  session?: ReviewerSession | null,
) {
  const failure =
    error instanceof ReviewFailure
      ? error
      : new ReviewFailure(503, "reviewer_authorization_unavailable");
  const response = reviewerReply(
    {
      code: failure.code,
      message:
        failure.status === 429 && failure.retryAfter
          ? retryMessage(failure.retryAfter)
          : failure.status === 401
            ? "Your session is no longer available. Sign in again."
            : failure.code === "reviewer_mfa_required"
              ? "Complete authenticator verification to continue."
              : failure.status === 403
                ? "Reviewer access is no longer available."
                : failure.status === 404 || failure.status === 409
                  ? "This review is no longer pending."
                  : "Review is unavailable. Try again.",
    },
    failure.status,
  );
  if (failure.status === 429 && failure.retryAfter)
    response.headers.set("Retry-After", String(failure.retryAfter));
  if (
    failure.status === 401 ||
    (failure.status === 403 && failure.code !== "reviewer_mfa_required")
  )
    await clearReviewerSession(response, session);
  return response;
}
export async function accessError(access: ReviewerAccess) {
  if (access.kind === "refresh")
    return reviewerReply(
      {
        code: "reviewer_refresh_required",
        message: "Refresh your session to continue.",
      },
      409,
    );
  const error =
    access.kind === "unauthorized"
      ? new ReviewFailure(401, "reviewer_session_invalid")
      : access.kind === "mfa"
        ? new ReviewFailure(403, "reviewer_mfa_required")
        : access.kind === "forbidden"
          ? new ReviewFailure(403, "reviewer_access_required")
          : new ReviewFailure(503, "reviewer_authorization_unavailable");
  return reviewerError(error, access.session);
}
