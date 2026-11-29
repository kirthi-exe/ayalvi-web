import { readBoundedBody } from "@/lib/security/body";
import { after } from "next/server";
import {
  sendWaitlistConfirmation,
  reportEmailFailure,
} from "@/lib/email/confirmation";
import { insertEntry } from "@/lib/supabase/waitlist";
import { validate } from "@/lib/validation/waitlist";
import { verifyAbuseProtection } from "@/lib/validation/abuse";
import { waitlistCollectionEnabled } from "@/lib/legal/collection";
export const runtime = "nodejs";
const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(request: Request) {
  if (!waitlistCollectionEnabled())
    return reply(
      { message: "Early Access registration is currently paused." },
      503,
    );
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    return reply({ message: "Submission not permitted." }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reply({ message: "Expected JSON." }, 415);
  try {
    const body = await readBoundedBody(request, 4096);
    if (body.status !== 200)
      return reply(
        {
          message:
            body.status === 413
              ? "Submission too large."
              : "Invalid submission.",
        },
        body.status,
      );
    let input: unknown;
    try {
      input = JSON.parse(body.text);
    } catch {
      return reply({ message: "Invalid submission." }, 400);
    }
    const result = validate(input);
    if (result.errors)
      return reply(
        {
          message: "Please check the highlighted fields.",
          errors: result.errors,
        },
        400,
      );
    if (!(await verifyAbuseProtection(request)))
      return reply({ message: "Please try again later." }, 400);
    const { code, referralCode } = await insertEntry(result.data);
    if (code)
      return reply(
        { message: "We couldn’t save your signup. Please try again shortly." },
        503,
      );
    if (referralCode) {
      try {
        // Next keeps this server task alive after the neutral response is sent.
        after(() => sendWaitlistConfirmation(result.data.email, referralCode));
      } catch {
        reportEmailFailure();
      }
    }
    // Referral codes are mailbox-only: returning one only for a new address
    // reveals membership to anyone who knows that address.
    return reply({ success: true });
  } catch {
    return reply(
      { message: "We couldn’t save your signup. Please try again shortly." },
      503,
    );
  }
}
