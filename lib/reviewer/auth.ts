import "server-only";
import { reviewerClient, reviewerConfig } from "./client";
import { readReviewerSession, type ReviewerSession } from "./session";
import { backendFailure, ReviewFailure } from "./failure";
export { reviewerCookie, reviewerCookieOptions } from "./session";
export type ReviewerAccess =
  | { kind: "unauthorized"; session?: ReviewerSession }
  | {
      kind: "authorized" | "mfa" | "refresh" | "forbidden" | "unavailable";
      session: ReviewerSession;
      token: string;
    };
export function authInvalid(error: {
  status?: number;
  name?: string;
  code?: string;
}) {
  return (
    error.name === "AuthSessionMissingError" ||
    error.name === "AuthInvalidJwtError" ||
    [401, 403].includes(error.status ?? 0) ||
    [
      "session_not_found",
      "session_expired",
      "bad_jwt",
      "invalid_jwt",
      "user_not_found",
      "user_banned",
    ].includes(error.code ?? "")
  );
}
export async function verifyReviewerIdentity(session: ReviewerSession) {
  const client = reviewerClient(session.access);
  const { data: verified, error: claimError } = await client.auth.getClaims(
    session.access,
  );
  if (claimError)
    throw new ReviewFailure(
      authInvalid(claimError) ? 401 : 503,
      authInvalid(claimError)
        ? "reviewer_session_invalid"
        : "reviewer_authorization_unavailable",
    );
  const claims = verified?.claims;
  if (
    !claims ||
    claims.role !== "authenticated" ||
    typeof claims.session_id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(claims.session_id)
  )
    throw new ReviewFailure(401, "reviewer_session_invalid");
  const { data, error } = await client.auth.getUser(session.access);
  if (error)
    throw new ReviewFailure(
      authInvalid(error) ? 401 : 503,
      authInvalid(error)
        ? "reviewer_session_invalid"
        : "reviewer_authorization_unavailable",
    );
  if (!data.user || data.user.id !== claims.sub)
    throw new ReviewFailure(401, "reviewer_session_invalid");
  if (data.user.app_metadata?.ayalvi_reviewer !== true)
    throw new ReviewFailure(403, "reviewer_access_required");
  return { client, aal: claims.aal, expires: claims.exp };
}
export async function authorizeReviewerToken(token: string) {
  const { url, key } = reviewerConfig();
  const response = await fetch(
    `${url}/rest/v1/rpc/reviewer_authorize_session`,
    {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok) throw await backendFailure(response);
  if ((await response.json()) !== true)
    throw new ReviewFailure(503, "reviewer_authorization_unavailable");
}
export async function reviewerAccess(
  override?: ReviewerSession,
  sensitive = true,
): Promise<ReviewerAccess> {
  const session = override ?? (await readReviewerSession());
  if (!session) return { kind: "unauthorized" };
  if (session.expires <= Date.now() / 1000 + 60)
    return { kind: "refresh", session, token: session.access };
  try {
    const identity = await verifyReviewerIdentity(session);
    if (identity.aal !== "aal2")
      return { kind: "mfa", session, token: session.access };
    if (sensitive) await authorizeReviewerToken(session.access);
    return { kind: "authorized", session, token: session.access };
  } catch (error) {
    if (error instanceof ReviewFailure) {
      const kind =
        error.status === 401
          ? "unauthorized"
          : error.code === "reviewer_mfa_required"
            ? "mfa"
            : error.status === 403
              ? "forbidden"
              : "unavailable";
      return kind === "unauthorized"
        ? { kind, session }
        : { kind, session, token: session.access };
    }
    return { kind: "unavailable", session, token: session.access };
  }
}
