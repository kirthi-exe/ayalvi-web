"use client";
/* eslint-disable @next/next/no-img-element -- protected, in-memory authenticator QR */
import { useEffect, useRef, useState } from "react";
import {
  invalidateReviewerTabs,
  reviewerRequest,
  ReviewerRequestFailure,
} from "./session-client";
type Factor = { choice: string; label: string };
export function ReviewerMfa({ context }: { context: string }) {
  const [factors, setFactors] = useState<Factor[] | null>(null),
    [setup, setSetup] = useState<{ qr: string; secret: string } | null>(null),
    [enrolling, setEnrolling] = useState(false),
    [code, setCode] = useState(""),
    [choice, setChoice] = useState("0"),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [denied, setDenied] = useState(false);
  const epoch = useRef(0),
    locked = useRef(false),
    input = useRef<HTMLInputElement>(null);
  async function action(kind: "status" | "enroll" | "verify") {
    if (locked.current || denied) return;
    locked.current = true;
    setBusy(true);
    setNotice("");
    const version = epoch.current;
    try {
      const data = await reviewerRequest<{
        next: string;
        factors?: Factor[];
        qr?: string;
        secret?: string;
        pending?: boolean;
      }>(
        "/admin/verifications/mfa/action",
        kind === "verify" ? { action: kind, code, choice } : { action: kind },
        context,
      );
      if (version !== epoch.current) return;
      if (data.next === "review") {
        setSetup(null);
        setCode("");
        invalidateReviewerTabs();
        window.location.replace("/admin/verifications");
        return;
      }
      if (data.factors) setFactors(data.factors);
      if (typeof data.pending === "boolean") setEnrolling(data.pending);
      if (data.qr && data.secret) {
        setSetup({ qr: data.qr, secret: data.secret });
        setEnrolling(true);
        setFactors([]);
        setCode("");
      }
    } catch (error) {
      if (version !== epoch.current) return;
      setCode("");
      if (
        error instanceof ReviewerRequestFailure &&
        ([401, 403].includes(error.status) ||
          error.code === "reviewer_context_changed")
      ) {
        setSetup(null);
        setDenied(true);
        invalidateReviewerTabs();
      }
      setNotice(
        error instanceof ReviewerRequestFailure
          ? (error.safeMessage ??
              "Authenticator verification is unavailable. Try again.")
          : "The connection was interrupted. Try again.",
      );
      input.current?.focus();
    } finally {
      locked.current = false;
      if (version === epoch.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (enrolling || factors?.length) input.current?.focus();
  }, [enrolling, factors]);
  useEffect(() => {
    const requestEpoch = epoch;
    const version = ++requestEpoch.current;
    queueMicrotask(() => {
      if (version === epoch.current) void action("status");
    });
    return () => {
      requestEpoch.current++;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === "hidden") {
        epoch.current++;
        setSetup(null);
        setCode("");
        setBusy(false);
        setNotice(
          "Setup details were cleared. You can restart setup or enter a current authenticator code.",
        );
      }
    };
    const invalidate = () => {
      epoch.current++;
      setSetup(null);
      setCode("");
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
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", invalidate);
    window.addEventListener("ayalvi-reviewer-invalidate", invalidate);
    return () => {
      channel?.close();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", invalidate);
      window.removeEventListener("ayalvi-reviewer-invalidate", invalidate);
    };
  }, []);
  return (
    <section aria-label="Reviewer authenticator verification" aria-busy={busy}>
      <h1>
        {factors?.length
          ? "Verify your authenticator."
          : "Set up your authenticator."}
      </h1>
      <p>
        Use a TOTP authenticator app to protect reviewer access. Profile reviews
        stay unavailable until verification is complete.
      </p>
      <p id="review-mfa-notice" role="status" aria-live="polite">
        {notice}
      </p>
      {denied ? (
        <a href="/admin/verifications/login">Return to sign in</a>
      ) : (
        <>
          {factors === null ? (
            <button
              className="button"
              disabled={busy}
              onClick={() => void action("status")}
            >
              Check authenticator
            </button>
          ) : (
            factors.length === 0 && (
              <>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => void action("enroll")}
                >
                  {enrolling
                    ? "Restart authenticator setup"
                    : "Start authenticator setup"}
                </button>
                {setup && (
                  <div className="reviewer-mfa-setup">
                    <img
                      src={setup.qr}
                      width="220"
                      height="220"
                      alt="Scan this QR code with your authenticator app"
                    />
                    <p>Or enter this setup key in your authenticator app:</p>
                    <code className="reviewer-setup-key">{setup.secret}</code>
                    <p>
                      Keep this key private. Enter a current six digit code
                      below to finish.
                    </p>
                  </div>
                )}
              </>
            )
          )}
          {(!!factors?.length || enrolling) && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void action("verify");
              }}
              aria-label="Verify authenticator"
            >
              {(factors?.length ?? 0) > 1 && (
                <label htmlFor="review-factor">
                  Authenticator
                  <select
                    id="review-factor"
                    value={choice}
                    onChange={(e) => setChoice(e.target.value)}
                  >
                    {factors!.map((f) => (
                      <option key={f.choice} value={f.choice}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label htmlFor="review-code">
                Authenticator code
                <input
                  ref={input}
                  id="review-code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  value={code}
                  aria-describedby="review-code-help review-mfa-notice"
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                />
              </label>
              <p id="review-code-help">
                Enter the current six digit code. If it expired, wait for the
                next code.
              </p>
              <button className="button" disabled={busy || code.length !== 6}>
                Verify authenticator
              </button>
            </form>
          )}
        </>
      )}
      <details>
        <summary>Lost access to your authenticator?</summary>
        <p>
          Stop here and use the separately approved internal account recovery
          procedure. Password or email access alone cannot restore reviewer
          access. Do not share a setup key or verification code. If no recovery
          operator has been appointed, reviewer access must remain unavailable.
        </p>
      </details>
    </section>
  );
}
