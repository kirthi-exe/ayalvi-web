"use client";
import { useEffect } from "react";
import { invalidateReviewerTabs, reviewerLock } from "./session-client";

// Fixed invalidation events only. Never put identity or credentials in browser storage.
export function ReviewerSessionBoundary() {
  useEffect(() => {
    let busy = false;
    const submit = (event: SubmitEvent) => {
      const form = event.target;
      if (
        form instanceof HTMLFormElement &&
        [
          "/admin/verifications/session",
          "/admin/verifications/logout",
        ].includes(new URL(form.action).pathname)
      ) {
        event.preventDefault();
        if (busy) return;
        busy = true;
        invalidateReviewerTabs();
        const button = form.querySelector<HTMLButtonElement>(
          'button[type="submit"],button:not([type])',
        );
        if (button) button.disabled = true;
        const action = new URL(form.action).pathname;
        const data = new URLSearchParams();
        new FormData(form).forEach((value, key) => {
          if (typeof value === "string") data.append(key, value);
        });
        void reviewerLock(async () => {
          try {
            const response = await fetch(action, {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: data,
              credentials: "same-origin",
              cache: "no-store",
              signal: AbortSignal.timeout(25000),
            });
            const destination = new URL(response.url);
            if (
              !response.ok ||
              destination.origin !== location.origin ||
              ![
                "/admin/verifications",
                "/admin/verifications/login",
                "/admin/verifications/mfa",
              ].includes(destination.pathname)
            )
              throw Error("Unavailable");
            location.assign(destination.pathname + destination.search);
          } catch {
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Full navigation discards the previous authenticated document and its state.
            location.assign(
              `/admin/verifications/login?${action.endsWith("logout") ? "logout_warning=1" : "error=1"}`,
            );
          } finally {
            busy = false;
            if (button) button.disabled = false;
          }
        });
      }
    };
    document.addEventListener("submit", submit, true);
    return () => {
      document.removeEventListener("submit", submit, true);
    };
  }, []);
  return null;
}
