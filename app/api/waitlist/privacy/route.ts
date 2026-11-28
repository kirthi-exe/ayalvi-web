import { after } from "next/server";
import { verifyAbuseProtection } from "@/lib/validation/abuse";
import {
  prepareProof,
  consumeProof,
  type Purpose,
} from "@/lib/supabase/waitlist-privacy";
import { sendPrivacyProof } from "@/lib/email/waitlist-privacy";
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
    if (!(await verifyAbuseProtection(request))) return reply(429);
    const reader = request.body?.getReader();
    if (!reader) return reply(400);
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1024) {
        await reader.cancel();
        return reply(413);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.length;
    }
    const body = JSON.parse(new TextDecoder().decode(bytes));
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
      // All membership-dependent work occurs after the identical HTTP response.
      after(async () => {
        try {
          const token = await prepareProof(email, purpose);
          if (token) await sendPrivacyProof(email, token, purpose);
        } catch {
          console.error("waitlist_privacy: request_failed");
        }
      });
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
      await consumeProof(body.token, purpose);
      return reply();
    }
    return reply(400);
  } catch {
    return reply(503);
  }
}
