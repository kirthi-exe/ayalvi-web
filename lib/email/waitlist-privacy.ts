import "server-only";
import { createEmailClient } from "./client";
import type { Purpose } from "../supabase/waitlist-privacy";
export async function sendPrivacyProof(
  email: string,
  token: string,
  purpose: Purpose,
) {
  try {
    if (process.env.WAITLIST_PRIVACY_EMAIL_ENABLED !== "true") return;
    const key = process.env.RESEND_API_KEY,
      from = process.env.WAITLIST_FROM_EMAIL;
    const site = new URL(process.env.NEXT_PUBLIC_SITE_URL || "");
    if (
      !key ||
      !from ||
      /[\r\n]/.test(from) ||
      site.protocol !== "https:" ||
      site.username ||
      site.password
    )
      throw Error();
    const link = new URL("/waitlist/privacy", site.origin);
    // Fragment is not sent to web-server access logs. GET never consumes proof.
    link.hash = new URLSearchParams({ token, purpose }).toString();
    const { error } = await createEmailClient(key).emails.send({
      from,
      to: [email],
      subject: "Your Ayalvi waitlist privacy request",
      text: `Confirm your ${purpose === "delete" ? "deletion" : "unsubscribe"} request using this single-use link within 30 minutes:\n${link}\nIf you did not request this, ignore this email. Opening the link does not change your registration.`,
    });
    if (error) throw Error();
  } catch {
    console.error("waitlist_privacy: delivery_failed");
  }
}
