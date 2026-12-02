import { reviewerAccess } from "@/lib/reviewer/auth";
import { sameOrigin } from "@/lib/admin/http";
import { readSmallBody } from "@/lib/reviewer/http";
import { parseReviewAction } from "@/lib/reviewer/contract";
import { callReviewer } from "@/lib/reviewer/edge";
import { createLoginLimiter } from "@/lib/admin/rate-limit";
import {
  accessError,
  reviewerError,
  reviewerReply,
} from "@/lib/reviewer/responses";
import { sessionContext } from "@/lib/reviewer/session";
const allowed = createLoginLimiter(Date.now, { client: 120, global: 1000 });
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return reviewerReply({ message: "Request not permitted." }, 403);
  if (!allowed(request.headers))
    return reviewerReply({ message: "Please try again later." }, 429);
  const access = await reviewerAccess();
  if (access.kind !== "authorized") return accessError(access);
  if (
    request.headers.get("x-reviewer-context") !== sessionContext(access.session)
  )
    return reviewerReply(
      {
        code: "reviewer_context_changed",
        message: "Your session changed. Reload this page.",
      },
      409,
    );
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return reviewerReply({ message: "Invalid request." }, 400);
  try {
    const raw = await readSmallBody(request);
    if (raw === null)
      return reviewerReply({ message: "Invalid request." }, 400);
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return reviewerReply({ message: "Invalid request." }, 400);
    }
    const action = parseReviewAction(data);
    if (!action) return reviewerReply({ message: "Invalid request." }, 400);
    return reviewerReply(await callReviewer(access.token, action));
  } catch (error) {
    return reviewerError(error, access.session);
  }
}
