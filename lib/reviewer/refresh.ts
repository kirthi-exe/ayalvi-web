import "server-only";
import { reviewerClient } from "./client";
import {
  authInvalid,
  authorizeReviewerToken,
  verifyReviewerIdentity,
} from "./auth";
import { ReviewFailure } from "./failure";
import { sessionFlight, updateSession, type ReviewerSession } from "./session";
export async function refreshReviewerSession(session: ReviewerSession) {
  return sessionFlight(session, async () => {
    let next = session;
    if (session.expires <= Date.now() / 1000 + 60) {
      const { data, error } = await reviewerClient().auth.refreshSession({
        refresh_token: session.refresh,
      });
      if (error)
        throw new ReviewFailure(
          authInvalid(error) || error.status === 400 ? 401 : 503,
          authInvalid(error) || error.status === 400
            ? "reviewer_session_invalid"
            : "reviewer_authorization_unavailable",
        );
      if (!data.session)
        throw new ReviewFailure(401, "reviewer_session_invalid");
      next = updateSession(session, data.session);
    }
    const identity = await verifyReviewerIdentity(next);
    next.expires = identity.expires;
    const destination =
      identity.aal === "aal2" ? ("review" as const) : ("mfa" as const);
    try {
      if (identity.aal === "aal2") await authorizeReviewerToken(next.access);
    } catch (error) {
      if (error instanceof ReviewFailure && error.status === 503)
        return { session: next, next: destination, error };
      throw error;
    }
    return { session: next, next: destination, error: undefined };
  });
}
