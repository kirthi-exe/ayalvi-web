import { redirect } from "next/navigation";
import { reviewerAccess } from "@/lib/reviewer/auth";
import { sessionContext } from "@/lib/reviewer/session";
export default async function ReviewerLogin({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const access = await reviewerAccess();
  if (!query.logout_warning) {
    if (access.kind === "authorized") redirect("/admin/verifications");
    if (access.kind === "mfa" || access.kind === "refresh")
      redirect("/admin/verifications/mfa");
  }
  return (
    <main id="main" className="document wrap admin-login">
      <p className="eyebrow">Reviewer access</p>
      <h1>Sign in to review.</h1>
      <p>Use your authorized reviewer account.</p>
      {query.logout_warning && (
        <p role="alert">
          Local sign out was requested, but provider revocation could not be
          confirmed. Do not assume other copies of the session were revoked.
          Retry sign out before leaving this device.
        </p>
      )}
      {query.logout_warning && access.session && (
        <form method="post" action="/admin/verifications/logout">
          <input
            type="hidden"
            name="context"
            value={sessionContext(access.session)}
          />
          <button className="button">Retry sign out</button>
        </form>
      )}
      <form
        method="post"
        action="/admin/verifications/session"
        aria-label="Reviewer sign in"
      >
        <label htmlFor="review-email">
          Email
          <input
            id="review-email"
            name="email"
            type="email"
            autoComplete="username"
            required
            maxLength={254}
          />
        </label>
        <label htmlFor="review-password">
          Password
          <input
            id="review-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={512}
          />
        </label>
        <button className="button" type="submit">
          Sign in
        </button>
        {query.error && (
          <p role="alert">
            Unable to sign in. Check your access or try again later.
          </p>
        )}
      </form>
    </main>
  );
}
