import { NextRequest, NextResponse } from "next/server";
import { contentSecurityPolicy } from "./lib/security/headers";

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  let mediaOrigin: string | undefined;
  try {
    const url = new URL(process.env.REVIEW_SUPABASE_URL ?? "");
    if (
      url.protocol === "https:" ||
      ["localhost", "127.0.0.1"].includes(url.hostname)
    )
      mediaOrigin = url.origin;
  } catch {
    /* Missing configuration denies external media. */
  }
  const policy = contentSecurityPolicy(nonce, mediaOrigin);
  const headers = new Headers(request.headers);
  // Never accept a nonce supplied by a caller.
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  // Native same-origin POST navigation needs its Origin for the CSRF check.
  response.headers.set("Referrer-Policy", "same-origin");
  return response;
}
export const config = { matcher: ["/admin/:path*"] };
