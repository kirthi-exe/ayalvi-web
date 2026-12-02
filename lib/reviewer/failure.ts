export type ReviewerFailureCode =
  | "reviewer_session_invalid"
  | "reviewer_access_required"
  | "reviewer_mfa_required"
  | "reviewer_authorization_unavailable";
export class ReviewFailure extends Error {
  constructor(
    public status: number,
    public code?: ReviewerFailureCode,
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
