import { NextResponse } from "next/server";
import { sameOrigin } from "@/lib/admin/http";
import { reviewerConfig } from "@/lib/reviewer/client";
import {
  readReviewerSession,
  clearReviewerSession,
  sessionContext,
} from "@/lib/reviewer/session";
import { readSmallBody } from "@/lib/reviewer/http";
import { reviewerReply } from "@/lib/reviewer/responses";
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return reviewerReply({ message: "Request not permitted." }, 403);
  const session = await readReviewerSession();
  const raw = await readSmallBody(request, 256);
  const context = raw !== null ? new URLSearchParams(raw).get("context") : null;
  if (session && context !== sessionContext(session))
    return reviewerReply(
      {
        code: "reviewer_context_changed",
        message: "Your session changed. Reload this page.",
      },
      409,
    );
  let failed = false;
  if (session) {
    try {
      const { url, key } = reviewerConfig();
      const response = await fetch(`${url}/auth/v1/logout?scope=local`, {
        method: "POST",
        headers: { apikey: key, Authorization: `Bearer ${session.access}` },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      // An expired/rejected JWT is not proof that its refresh session was revoked.
      failed = !response.ok;
    } catch {
      failed = true;
    }
  }
  const response = NextResponse.redirect(
    new URL(
      `/admin/verifications/login${failed ? "?logout_warning=1" : ""}`,
      request.url,
    ),
    303,
  );
  response.headers.set("Cache-Control", "private, no-store");
  await clearReviewerSession(response, session);
  return response;
}
