"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { genderOptions, interestOptions } from "@/lib/constants/site";
import { incomingReferral, completeReferral } from "@/lib/referrals/storage";
import { getUtm, track } from "@/lib/analytics/events";
import { retryMessage, retrySeconds } from "@/lib/security/retry";
export function WaitlistForm({
  collectionEnabled = false,
}: {
  collectionEnabled?: boolean;
}) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [backendPaused, setBackendPaused] = useState(false);
  const retryAt = useRef(0);
  const started = useRef(false);
  const inFlight = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current || !collectionEnabled) return;
    const remaining = Math.ceil((retryAt.current - Date.now()) / 1000);
    if (remaining > 0) {
      setMessage(retryMessage(remaining));
      return;
    }
    inFlight.current = true;
    setPending(true);
    setErrors({});
    setMessage("");
    const referralCode = incomingReferral();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const response = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          ...values,
          is_18_plus: values.is_18_plus === "on",
          ...getUtm(),
          ...(referralCode ? { referral_code: referralCode } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 503 && result.code === "registration_paused") {
          setBackendPaused(true);
          return;
        }
        if (response.status === 429) {
          const retry = retrySeconds(response.headers.get("Retry-After"));
          if (retry) retryAt.current = Date.now() + retry * 1000;
          setMessage(
            retry ? retryMessage(retry) : "Please wait before trying again.",
          );
          return;
        }
        setErrors(result.errors || {});
        setMessage(result.message || "Please try again.");
        requestAnimationFrame(() =>
          form.current
            ?.querySelector<HTMLElement>('[aria-invalid="true"]')
            ?.focus(),
        );
        return;
      }
      completeReferral(result.referralCode);
      track("waitlist_completed");
      if (referralCode) track("referral_signup_completed");
      router.push("/waitlist/success");
    } catch {
      setMessage(
        "We couldn’t connect. Please check your connection and try again.",
      );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  const attrs = (name: string) => ({
    id: name,
    name,
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });
  const error = (name: string) =>
    errors[name] ? (
      <span className="field-error" id={`${name}-error`}>
        {errors[name]}
      </span>
    ) : null;
  if (!collectionEnabled || backendPaused)
    return (
      <section
        className="waitlist-form"
        aria-label="Ayalvi Early Access waitlist"
        role="status"
        aria-live="polite"
      >
        <h3>Early Access registration is currently paused.</h3>
        <p>Please check back later.</p>
      </section>
    );
  return (
    <form
      ref={form}
      onSubmit={submit}
      onFocus={() => {
        if (!started.current) {
          track("waitlist_started");
          started.current = true;
        }
      }}
      className="waitlist-form"
      aria-label="Ayalvi Early Access waitlist"
    >
      <div className="form-top">
        <span className="eyebrow">YOUR NEXT CHAPTER</span>
        <span aria-hidden="true">↗</span>
      </div>
      <label htmlFor="email">Email address</label>
      <input
        {...attrs("email")}
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
        required
        maxLength={254}
      />
      {error("email")}
      <label htmlFor="city_region">City / Region</label>
      <input
        {...attrs("city_region")}
        autoComplete="address-level2"
        placeholder="e.g. Zürich, Switzerland"
        required
        minLength={2}
        maxLength={100}
      />
      {error("city_region")}
      <div className="form-grid">
        {[
          ["gender", "Gender", genderOptions],
          ["interested_in", "Dating preference", interestOptions],
        ].map(([name, label, options]) => (
          <div key={name as string}>
            <label htmlFor={name as string}>{label}</label>
            <select {...attrs(name as string)} required defaultValue="">
              <option value="" disabled>
                Select an option
              </option>
              {(options as readonly string[]).map((o) => (
                <option key={o} value={o}>
                  {o === "Non-binary" ? "Nonbinary" : o}
                </option>
              ))}
            </select>
            {error(name as string)}
          </div>
        ))}
      </div>
      <label htmlFor="heard_from">
        How did you hear about Ayalvi?{" "}
        <span className="optional">(optional)</span>
      </label>
      <input
        {...attrs("heard_from")}
        placeholder="Instagram, a friend, somewhere else…"
        maxLength={120}
      />
      {error("heard_from")}
      <div className="honeypot" aria-hidden="true">
        <label htmlFor="website">Leave this empty</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <label className="checkbox" htmlFor="is_18_plus">
        <input {...attrs("is_18_plus")} type="checkbox" required />I confirm
        that I am 18 or older.
      </label>
      {error("is_18_plus")}
      <button className="button" disabled={pending} type="submit">
        {pending ? "Joining…" : "Join the Ayalvi Waitlist"}{" "}
        <span aria-hidden="true">↗</span>
      </button>
      <p className="form-feedback" role="status" aria-live="polite">
        {message}
      </p>
      <p className="microcopy">
        No spam. We’ll only contact you about Ayalvi Early Access and important
        launch updates.
      </p>
      <p className="microcopy">
        Read our <Link href="/privacy">Privacy Notice</Link> and{" "}
        <Link href="/terms">Terms</Link>.
      </p>
    </form>
  );
}
