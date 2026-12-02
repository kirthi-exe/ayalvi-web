"use client";
import { useEffect, useState, useRef } from "react";
import {
  reviewerRequest,
  ReviewerRequestFailure,
  invalidateReviewerTabs,
} from "./session-client";
export function ReviewerSessionGate({ context }: { context: string }) {
  const [notice, setNotice] = useState("Refreshing your session…"),
    [busy, setBusy] = useState(true),
    [denied, setDenied] = useState(false);
  const epoch = useRef(0),
    locked = useRef(false);
  async function refresh() {
    if (locked.current || denied) return;
    const version = epoch.current;
    locked.current = true;
    setBusy(true);
    try {
      const result = await reviewerRequest<{ next: string }>(
        "/admin/verifications/session/refresh",
        {},
        context,
      );
      if (version !== epoch.current) return;
      window.location.replace(
        result.next === "review"
          ? "/admin/verifications"
          : "/admin/verifications/mfa",
      );
    } catch (error) {
      if (version !== epoch.current) return;
      if (
        error instanceof ReviewerRequestFailure &&
        [401, 403].includes(error.status)
      )
        invalidateReviewerTabs();
      setNotice(
        error instanceof ReviewerRequestFailure && error.status === 401
          ? "Your session is no longer available. Sign in again."
          : "Your session could not be refreshed. Try again or sign in again.",
      );
      setBusy(false);
    } finally {
      locked.current = false;
    }
  }
  useEffect(() => {
    const requestEpoch = epoch;
    const version = ++requestEpoch.current;
    queueMicrotask(() => {
      if (version === epoch.current) void refresh();
    });
    const invalidate = () => {
      requestEpoch.current++;
      setDenied(true);
      setBusy(false);
      setNotice("Your session changed. Return to sign in.");
    };
    const channel =
      "BroadcastChannel" in window
        ? new BroadcastChannel("ayalvi-reviewer-session")
        : null;
    if (channel)
      channel.onmessage = (e) => {
        if (e.data === "invalidate") invalidate();
      };
    window.addEventListener("pagehide", invalidate);
    window.addEventListener("ayalvi-reviewer-invalidate", invalidate);
    return () => {
      requestEpoch.current++;
      channel?.close();
      window.removeEventListener("pagehide", invalidate);
      window.removeEventListener("ayalvi-reviewer-invalidate", invalidate);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <main id="main" className="document wrap admin-login">
      <h1>Checking your session.</h1>
      <p role="status">{notice}</p>
      <button
        className="button"
        disabled={busy || denied}
        onClick={() => void refresh()}
      >
        Try again
      </button>
      <p>
        <a href="/admin/verifications/login">Return to sign in</a>
      </p>
    </main>
  );
}
