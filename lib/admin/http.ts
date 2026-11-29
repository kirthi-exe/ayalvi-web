import { readBoundedBody } from "../security/body";
import "server-only";
import { NextResponse } from "next/server";
export function adminRedirect(request: Request, path: string) {
  const response = NextResponse.redirect(new URL(path, request.url), 303);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return response;
}
export function sameOrigin(request: Request) {
  return request.headers.get("origin") === new URL(request.url).origin;
}
export async function readPassword(request: Request) {
  if (
    request.headers.get("content-type")?.split(";")[0] !==
    "application/x-www-form-urlencoded"
  )
    return null;
  try {
    const body = await readBoundedBody(request, 1024);
    if (body.status !== 200) return null;
    const form = new URLSearchParams(body.text);
    if (
      [...form.keys()].some((key) => key !== "password") ||
      form.getAll("password").length !== 1
    )
      return null;
    const value = form.get("password");
    return value && value.length <= 256 ? value : null;
  } catch {
    return null;
  }
}
