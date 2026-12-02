import { readBoundedBody } from "@/lib/security/body";
import { BudgetFailure } from "@/lib/security/budget";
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
      {
        code: "registration_paused",
        message: "Early Access registration is currently paused.",
      },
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
      return Response.json(
        { message: "Please try again later." },
        {
          status: 429,
          headers: { "Cache-Control": "no-store", "Retry-After": "900" },
        },
      );
    const { code } = await insertEntry(result.data, request.headers);
    if (code)
      return reply(
        { message: "We couldn’t save your signup. Please try again shortly." },
        503,
      );
    // The neutral RPC does not disclose a referral code or insertion outcome.
    return reply({ success: true });
  } catch (error) {
    if (error instanceof BudgetFailure && error.status === 429)
      return Response.json(
        { message: "Please wait before trying again." },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(error.retryAfter),
          },
        },
      );
    if (error instanceof BudgetFailure && error.paused)
      return reply(
        {
          code: "registration_paused",
          message: "Early Access registration is currently paused.",
        },
        503,
      );
    return reply(
      { message: "We couldn’t save your signup. Please try again shortly." },
      503,
    );
  }
}
