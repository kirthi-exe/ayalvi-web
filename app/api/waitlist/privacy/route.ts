import { readBoundedBody } from "@/lib/security/body";
import { after } from "next/server";
import { verifyAbuseProtection } from "@/lib/validation/abuse";
import {
  prepareProof,
  consumeProof,
  type Purpose,
} from "@/lib/supabase/waitlist-privacy";
import { sendPrivacyProof } from "@/lib/email/waitlist-privacy";
import { BudgetFailure } from "@/lib/security/budget";
export const runtime = "nodejs";
const reply = (status = 200) =>
  Response.json(
    { received: true },
    { status, headers: { "Cache-Control": "no-store" } },
  );
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return reply(403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reply(415);
  if (process.env.WAITLIST_PRIVACY_EMAIL_ENABLED !== "true") return reply(503);
  try {
    const raw = await readBoundedBody(request, 1024);
    if (raw.status !== 200) return reply(raw.status);
    let body;
    try {
      body = JSON.parse(raw.text);
    } catch {
      return reply(400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body))
      return reply(400);
    if (body.purpose !== "unsubscribe" && body.purpose !== "delete")
      return reply(400);
    const purpose: Purpose = body.purpose;
    if (body.action === "request") {
      if (
        Object.keys(body).some(
          (k) => !["action", "email", "purpose"].includes(k),
        ) ||
        typeof body.email !== "string" ||
        body.email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
      )
        return reply(400);
      const email = body.email.trim().toLowerCase();
      if (!(await verifyAbuseProtection(request, "mailbox_issue"))) {
        const response = reply(429);
        response.headers.set("Retry-After", "900");
        return response;
      }
      // Await the metered RPC so outages/quotas are actionable. Membership and
      // per-mailbox issuance outcomes never change the public receipt.
      const token = await prepareProof(email, purpose, request.headers);
      if (token) after(() => sendPrivacyProof(email, token, purpose));
      return reply();
    }
    if (body.action === "confirm") {
      if (
        Object.keys(body).some(
          (k) => !["action", "token", "purpose"].includes(k),
        ) ||
        typeof body.token !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(body.token)
      )
        return reply(400);
      if (!(await verifyAbuseProtection(request, "mailbox_verify"))) {
        const response = reply(429);
        response.headers.set("Retry-After", "900");
        return response;
      }
      await consumeProof(body.token, purpose, request.headers);
      return reply();
    }
    return reply(400);
  } catch (error) {
    if (error instanceof BudgetFailure && error.status === 429) {
      const response = reply(429);
      response.headers.set("Retry-After", String(error.retryAfter));
      return response;
    }
    return reply(503);
  }
}
