"use client";
import { useEffect } from "react";

// Fixed invalidation events only. Never put identity or credentials in browser storage.
export function ReviewerSessionBoundary() {
  useEffect(() => {
    if (!("BroadcastChannel" in window)) return;
    const channel = new BroadcastChannel("ayalvi-reviewer-session");
    const submit = (event: SubmitEvent) => {
      const form = event.target;
      if (
        form instanceof HTMLFormElement &&
        [
          "/admin/verifications/session",
          "/admin/verifications/logout",
        ].includes(new URL(form.action).pathname)
      )
        channel.postMessage("invalidate");
    };
    document.addEventListener("submit", submit, true);
    return () => {
      document.removeEventListener("submit", submit, true);
      channel.close();
    };
  }, []);
  return null;
}
