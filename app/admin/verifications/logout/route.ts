import { NextResponse } from "next/server";
import { sameOrigin } from "@/lib/admin/http";
import { reviewerCookie, reviewerCookieOptions } from "@/lib/reviewer/auth";
import { privateReply } from "@/lib/reviewer/http";
import { cookies } from "next/headers";
import { reviewerConfig } from "@/lib/reviewer/client";
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return privateReply({ message: "Request not permitted." }, 403);
  // Revoke the Auth session as well as the browser cookie. Supabase access JWTs
  // still need backend session_id enforcement for immediate replay revocation.
  const token = (await cookies()).get(reviewerCookie())?.value;
  if (token && token.length <= 3800) {
    try {
      const { url, key } = reviewerConfig();
      await fetch(`${url}/auth/v1/logout?scope=local`, {
        method: "POST",
        headers: { apikey: key, Authorization: `Bearer ${token}` },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      /* Cookie clearing remains available during an Auth outage. */
    }
  }
  const response = NextResponse.redirect(
    new URL("/admin/verifications/login", request.url),
    303,
  );
  response.headers.set("Cache-Control", "private, no-store");
  response.cookies.set(reviewerCookie(), "", {
    ...reviewerCookieOptions(),
    maxAge: 0,
    expires: new Date(0),
  });
  return response;
}
