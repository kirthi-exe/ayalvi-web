import { sameOrigin } from "@/lib/admin/http";
import { createLoginLimiter } from "@/lib/admin/rate-limit";
import {
  readReviewerSession,
  sessionContext,
  writeReviewerSession,
} from "@/lib/reviewer/session";
import { refreshReviewerSession } from "@/lib/reviewer/refresh";
import { reviewerError, reviewerReply } from "@/lib/reviewer/responses";
import { ReviewFailure } from "@/lib/reviewer/failure";
import { consumeAdmission, BudgetFailure } from "@/lib/security/budget";
const allowed = createLoginLimiter(Date.now, { client: 600, global: 6000 });
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return reviewerReply({ message: "Request not permitted." }, 403);
  if (!allowed(request.headers))
    return reviewerError(new ReviewFailure(429, "rate_limited", 900));
  const session = await readReviewerSession();
  if (!session)
    return reviewerError(new ReviewFailure(401, "reviewer_session_invalid"));
  if (request.headers.get("x-reviewer-context") !== sessionContext(session))
    return reviewerReply(
      {
        code: "reviewer_context_changed",
        message: "Your session changed. Reload this page.",
      },
      409,
    );
  try {
    await consumeAdmission("reviewer_refresh", request.headers);
    const result = await refreshReviewerSession(session);
    const response = result.error
      ? await reviewerError(result.error, session)
      : reviewerReply({ next: result.next });
    if (result.session.revision !== session.revision)
      await writeReviewerSession(response, result.session);
    return response;
  } catch (error) {
    if (error instanceof BudgetFailure)
      return reviewerError(
        new ReviewFailure(
          error.status,
          error.status === 429
            ? "rate_limited"
            : "reviewer_authorization_unavailable",
          error.retryAfter,
        ),
        session,
      );
    return reviewerError(error, session);
  }
}
