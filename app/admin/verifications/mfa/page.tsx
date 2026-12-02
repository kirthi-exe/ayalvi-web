import { redirect } from "next/navigation";
import { reviewerAccess } from "@/lib/reviewer/auth";
import { sessionContext } from "@/lib/reviewer/session";
import { ReviewerMfa } from "@/components/reviewer/mfa";
import { ReviewerSessionGate } from "@/components/reviewer/session-gate";
export const runtime = "nodejs";
export default async function ReviewerMfaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const access = await reviewerAccess();
  if (access.kind === "unauthorized") redirect("/admin/verifications/login");
  const context = sessionContext(access.session);
  if (access.kind === "refresh")
    return <ReviewerSessionGate context={context} />;
  if (access.kind === "authorized") redirect("/admin/verifications");
  return (
    <main id="main" className="document wrap admin-login">
      {query.logout_warning && (
        <p role="alert">
          Provider revocation of the previous session could not be confirmed.
          Use the approved internal recovery procedure if this device is shared.
          Do not assume other copies were revoked.
        </p>
      )}
      {access.kind === "mfa" ? (
        <ReviewerMfa context={context} />
      ) : (
        <>
          <h1>
            {access.kind === "forbidden"
              ? "Reviewer access required."
              : "Verification is unavailable."}
          </h1>
          <p>Profile reviews cannot be opened. Try again later or sign out.</p>
          <a href="/admin/verifications/mfa">Try again</a>
        </>
      )}
      <form method="post" action="/admin/verifications/logout">
        <input type="hidden" name="context" value={context} />
        <button className="button secondary">Sign out</button>
      </form>
    </main>
  );
}
