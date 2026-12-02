import { sameOrigin } from "@/lib/admin/http";
import { createLoginLimiter } from "@/lib/admin/rate-limit";
import { consumeAdmission, BudgetFailure } from "@/lib/security/budget";
import { readSmallBody } from "@/lib/reviewer/http";
import {
  reviewerAccess,
  verifyReviewerIdentity,
  authorizeReviewerToken,
  authInvalid,
} from "@/lib/reviewer/auth";
import {
  readReviewerSession,
  sessionContext,
  updateSession,
  writeReviewerSession,
} from "@/lib/reviewer/session";
import {
  accessError,
  reviewerError,
  reviewerReply,
} from "@/lib/reviewer/responses";
import { ReviewFailure } from "@/lib/reviewer/failure";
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
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return reviewerReply({ message: "Invalid request." }, 400);
  let rotated: typeof session | undefined;
  try {
    const raw = await readSmallBody(request, 1024);
    if (!raw) return reviewerReply({ message: "Invalid request." }, 400);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return reviewerReply({ message: "Invalid request." }, 400);
    }
    if (
      !body ||
      Array.isArray(body) ||
      typeof body !== "object" ||
      !["status", "enroll", "verify"].includes(String(body.action)) ||
      Object.keys(body).some(
        (k) => !["action", "code", "choice"].includes(k),
      ) ||
      (body.action !== "verify" && Object.keys(body).length !== 1)
    )
      return reviewerReply({ message: "Invalid request." }, 400);
    await consumeAdmission(
      body.action === "enroll"
        ? "mfa_enroll"
        : body.action === "verify"
          ? "mfa_verify"
          : "mfa_session",
      request.headers,
    );
    const access = await reviewerAccess(session, false);
    if (!["mfa", "authorized"].includes(access.kind))
      return accessError(access);
    const { client, aal } = await verifyReviewerIdentity(session);
    const restored = await client.auth.setSession({
      access_token: session.access,
      refresh_token: session.refresh,
    });
    if (restored.error)
      throw new ReviewFailure(
        authInvalid(restored.error) ? 401 : 503,
        authInvalid(restored.error)
          ? "reviewer_session_invalid"
          : "reviewer_authorization_unavailable",
      );
    const factors = await client.auth.mfa.listFactors();
    if (factors.error || !factors.data)
      throw new ReviewFailure(
        factors.error && authInvalid(factors.error) ? 401 : 503,
        factors.error && authInvalid(factors.error)
          ? "reviewer_session_invalid"
          : "reviewer_authorization_unavailable",
      );
    const verified = factors.data.all.filter(
      (f) => f.factor_type === "totp" && f.status === "verified",
    );
    if (aal === "aal2") {
      await authorizeReviewerToken(session.access);
      return reviewerReply({ next: "review" });
    }
    if (body.action === "status")
      return reviewerReply({
        next: "mfa",
        factors: verified.map((_, i) => ({
          choice: String(i),
          label: `Authenticator ${i + 1}`,
        })),
        setup: verified.length === 0,
        pending:
          !!session.enrollment &&
          factors.data.all.some(
            (f) =>
              f.id === session.enrollment &&
              f.status === "unverified" &&
              f.factor_type === "totp",
          ),
      });
    if (body.action === "enroll") {
      if (verified.length)
        return reviewerReply(
          {
            code: "reviewer_mfa_code_invalid",
            message: "Use your existing authenticator to continue.",
          },
          400,
        );
      for (const f of factors.data.all.filter(
        (f) => f.factor_type === "totp" && f.status === "unverified",
      )) {
        const removed = await client.auth.mfa.unenroll({ factorId: f.id });
        if (removed.error)
          throw new ReviewFailure(503, "reviewer_authorization_unavailable");
      }
      const { data, error } = await client.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Ayalvi reviewer",
      });
      if (error || !data)
        throw new ReviewFailure(503, "reviewer_authorization_unavailable");
      const qr = data.totp.qr_code;
      if (
        !/^[A-Z2-7]{16,128}$/.test(data.totp.secret) ||
        !qr.startsWith("data:image/svg+xml;utf-8,") ||
        // Supabase's supported SVG can exceed 400 KiB for long account labels.
        // Keep a bounded provider response without rejecting legitimate setup.
        qr.length > 1024 * 1024
      )
        throw new ReviewFailure(503, "reviewer_authorization_unavailable");
      const next = {
        ...session,
        revision: session.revision + 1,
        enrollment: data.id,
      };
      const response = reviewerReply({
        next: "mfa",
        secret: data.totp.secret,
        qr: `data:image/svg+xml;base64,${Buffer.from(qr.slice("data:image/svg+xml;utf-8,".length)).toString("base64")}`,
      });
      await writeReviewerSession(response, next);
      return response;
    }
    if (
      typeof body.code !== "string" ||
      !/^\d{6}$/.test(body.code) ||
      (body.choice !== undefined &&
        (typeof body.choice !== "string" || !/^\d{1,2}$/.test(body.choice)))
    )
      return reviewerReply(
        { message: "Enter the six digit code from your authenticator." },
        400,
      );
    const factor = verified.length
      ? verified[Number(body.choice ?? "0")]
      : factors.data.all.find(
          (f) =>
            f.id === session.enrollment &&
            f.factor_type === "totp" &&
            f.status === "unverified",
        );
    if (!factor)
      return reviewerReply(
        {
          code: "reviewer_mfa_setup_expired",
          message:
            "Setup is no longer available. Start authenticator setup again.",
        },
        400,
      );
    const challenge = await client.auth.mfa.challenge({ factorId: factor.id });
    if (challenge.error || !challenge.data) {
      if (challenge.error && authInvalid(challenge.error))
        throw new ReviewFailure(401, "reviewer_session_invalid");
      if (challenge.error?.status && challenge.error.status >= 500)
        throw new ReviewFailure(503, "reviewer_authorization_unavailable");
      return reviewerReply(
        {
          code: "reviewer_mfa_code_invalid",
          message:
            "Verification could not be completed. Try a current code from your authenticator.",
        },
        400,
      );
    }
    const result = await client.auth.mfa.verify({
      factorId: factor.id,
      challengeId: challenge.data.id,
      code: body.code,
    });
    if (result.error || !result.data) {
      if (result.error && authInvalid(result.error))
        throw new ReviewFailure(401, "reviewer_session_invalid");
      if (result.error?.status && result.error.status >= 500)
        throw new ReviewFailure(503, "reviewer_authorization_unavailable");
      return reviewerReply(
        {
          code: "reviewer_mfa_code_invalid",
          message:
            "That code could not be verified. Try a current code from your authenticator.",
        },
        400,
      );
    }
    const next = updateSession(
      session,
      {
        access_token: result.data.access_token,
        refresh_token: result.data.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + result.data.expires_in,
      },
      true,
    );
    const identity = await verifyReviewerIdentity(next);
    if (identity.aal !== "aal2")
      throw new ReviewFailure(403, "reviewer_mfa_required");
    next.expires = identity.expires;
    rotated = next;
    await authorizeReviewerToken(next.access);
    const response = reviewerReply({ next: "review" });
    await writeReviewerSession(response, next);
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
    const response = await reviewerError(error, session);
    // Preserve successful Auth token rotation during a backend outage, while
    // continuing to deny all reviewer data until authorization recovers.
    if (rotated && response.status === 503)
      await writeReviewerSession(response, rotated);
    return response;
  }
}
