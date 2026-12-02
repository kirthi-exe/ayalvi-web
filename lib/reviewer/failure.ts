import { retrySeconds } from "../security/retry";
export type ReviewerFailureCode =
  | "rate_limited"
  | "reviewer_session_invalid"
  | "reviewer_access_required"
  | "reviewer_mfa_required"
  | "reviewer_authorization_unavailable";
export class ReviewFailure extends Error {
  constructor(
    public status: number,
    public code?: ReviewerFailureCode,
    public retryAfter?: number,
  ) {
    super("Review unavailable");
  }
}
export async function backendFailure(response: Response) {
  let marker: unknown;
  try {
    const data = await response.json();
    marker = data.code === "PT403" ? data.message : data.code;
  } catch {
    /* No provider detail is forwarded. */
  }
  if (response.status === 429) {
    const retry = retrySeconds(response.headers.get("Retry-After"));
    return marker === "rate_limited" && retry
      ? new ReviewFailure(429, "rate_limited", retry)
      : new ReviewFailure(503, "reviewer_authorization_unavailable");
  }
  if (response.status === 401)
    return new ReviewFailure(401, "reviewer_session_invalid");
  if (response.status === 403)
    return new ReviewFailure(
      403,
      marker === "reviewer_mfa_required"
        ? "reviewer_mfa_required"
        : "reviewer_access_required",
    );
  return new ReviewFailure(
    [400, 404, 409].includes(response.status) ? response.status : 503,
    response.status >= 500 ? "reviewer_authorization_unavailable" : undefined,
  );
}
