"use client";
import { useEffect, useState, useRef } from "react";
import { retryMessage, retrySeconds } from "@/lib/security/retry";
export default function WaitlistPrivacyPage() {
  const [token, setToken] = useState(""),
    [purpose, setPurpose] = useState("unsubscribe"),
    [email, setEmail] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const initialProof = useRef<{ token: string; purpose: string } | null>(null);
  const inFlight = useRef(false);
  const retryAt = useRef(0);
  useEffect(() => {
    let active = true;
    const p = new URLSearchParams(location.hash.slice(1));
    const t = initialProof.current?.token ?? p.get("token");
    const requestedPurpose = initialProof.current?.purpose ?? p.get("purpose");
    if (t && /^[A-Za-z0-9_-]{43}$/.test(t)) {
      initialProof.current = {
        token: t,
        purpose: requestedPurpose === "delete" ? "delete" : "unsubscribe",
      };
      queueMicrotask(() => {
        if (!active) return;
        setToken(t);
        if (requestedPurpose === "delete") setPurpose("delete");
      });
    }
    history.replaceState(null, "", location.pathname);
    return () => {
      active = false;
    };
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const remaining = Math.ceil((retryAt.current - Date.now()) / 1000);
    if (remaining > 0) {
      setMessage(retryMessage(remaining));
      return;
    }
    inFlight.current = true;
    setBusy(true);
    try {
      const r = await fetch("/api/waitlist/privacy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify(
          token
            ? { action: "confirm", purpose, token }
            : { action: "request", purpose, email },
        ),
      });
      if (r.status === 429) {
        const retry = retrySeconds(r.headers.get("Retry-After"));
        if (retry) retryAt.current = Date.now() + retry * 1000;
        setMessage(
          retry ? retryMessage(retry) : "Please wait before trying again.",
        );
        return;
      }
      setMessage(
        r.ok
          ? token
            ? "Request received. Valid, unexpired requests have been applied."
            : "Request received. If eligible, a confirmation email will be queued. Delivery may take time."
          : "This service is unavailable. Please try again later.",
      );
      if (r.ok) {
        setToken("");
        setEmail("");
      }
    } catch {
      setMessage("This service is unavailable. Please try again later.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <main id="main" className="document wrap">
      <h1>Waitlist privacy</h1>
      <p>
        Changes require confirmation from your mailbox. Links expire after 30
        minutes and can be used once.
      </p>
      <form onSubmit={submit}>
        {!token && (
          <>
            <label>
              Email
              <input
                type="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              Request
              <select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
              >
                <option value="unsubscribe">Unsubscribe</option>
                <option value="delete">Delete registration</option>
              </select>
            </label>
          </>
        )}
        <button disabled={busy}>
          {token
            ? `Confirm ${purpose === "delete" ? "deletion" : "unsubscribe"}`
            : "Request confirmation"}
        </button>
      </form>
      <p role="status">{message}</p>
    </main>
  );
}
