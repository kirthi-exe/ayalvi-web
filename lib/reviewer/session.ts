import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import type { Session } from "@supabase/supabase-js";
import { reviewerConfig } from "./client";
export const reviewerCookie = () =>
  process.env.NODE_ENV === "production"
    ? "__Secure-ayalvi-reviewer"
    : "ayalvi-reviewer";
export const reviewerCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/admin/verifications",
});
export type ReviewerSession = {
  handle: string;
  revision: number;
  access: string;
  refresh: string;
  expires: number;
  started: number;
  elevated: boolean;
  enrollment?: string;
};
const handlePattern = /^[a-f0-9]{32}$/;
function key() {
  const raw = process.env.REVIEW_SESSION_ENCRYPTION_KEY;
  if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw))
    throw Error("Reviewer session unavailable");
  const value = Buffer.from(raw, "base64url");
  if (value.length !== 32) throw Error("Reviewer session unavailable");
  return value;
}
export function sessionContext(s: ReviewerSession) {
  return createHash("sha256").update(s.handle).digest("base64url");
}
function name(s: ReviewerSession) {
  return `${reviewerCookie()}-${s.handle}-${s.revision}`;
}
function aad(handle: string, revision: number) {
  return Buffer.from(
    `reviewer:v1:${reviewerConfig().url}:${handle}:${revision}`,
  );
}
export function sealSession(s: ReviewerSession) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(aad(s.handle, s.revision));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(s)),
    cipher.final(),
  ]);
  const value = Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString(
    "base64url",
  );
  if (value.length > 3600) throw Error("Reviewer session unavailable");
  return value;
}
export function sessionDeadline(s: ReviewerSession) {
  return s.started + (s.elevated ? 8 * 60 * 60 : 10 * 60) * 1000;
}
export function openSession(
  value: string,
  handle: string,
  revision: number,
): ReviewerSession | null {
  if (
    value.length > 3600 ||
    !handlePattern.test(handle) ||
    revision < 0 ||
    revision > 4096
  )
    return null;
  try {
    const raw = Buffer.from(value, "base64url"),
      decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    decipher.setAAD(aad(handle, revision));
    decipher.setAuthTag(raw.subarray(12, 28));
    const s = JSON.parse(
      Buffer.concat([
        decipher.update(raw.subarray(28)),
        decipher.final(),
      ]).toString(),
    ) as ReviewerSession;
    if (
      s.handle !== handle ||
      s.revision !== revision ||
      typeof s.access !== "string" ||
      !s.access ||
      typeof s.refresh !== "string" ||
      !s.refresh ||
      !Number.isSafeInteger(s.expires) ||
      !Number.isSafeInteger(s.started) ||
      typeof s.elevated !== "boolean" ||
      (s.enrollment !== undefined && !/^[0-9a-f-]{36}$/i.test(s.enrollment))
    )
      return null;
    if (s.started > Date.now() || Date.now() >= sessionDeadline(s)) return null;
    return s;
  } catch {
    return null;
  }
}
export function newSession(s: Session): ReviewerSession {
  if (!s.access_token || !s.refresh_token || !s.expires_at)
    throw Error("Reviewer session unavailable");
  return {
    handle: randomBytes(16).toString("hex"),
    revision: 0,
    access: s.access_token,
    refresh: s.refresh_token,
    expires: s.expires_at,
    started: Date.now(),
    elevated: false,
  };
}
export function updateSession(
  s: ReviewerSession,
  next: Pick<Session, "access_token" | "refresh_token" | "expires_at">,
  elevated = s.elevated,
): ReviewerSession {
  if (
    !next.access_token ||
    !next.refresh_token ||
    !next.expires_at ||
    s.revision >= 4096
  )
    throw Error("Reviewer session unavailable");
  return {
    ...s,
    revision: s.revision + 1,
    access: next.access_token,
    refresh: next.refresh_token,
    expires: next.expires_at,
    elevated,
    enrollment: undefined,
  };
}
export async function readReviewerSession() {
  const jar = await cookies(),
    handle = jar.get(reviewerCookie())?.value;
  if (!handle || !handlePattern.test(handle)) return null;
  const prefix = `${reviewerCookie()}-${handle}-`;
  const entries = jar
    .getAll()
    .filter((c) => c.name.startsWith(prefix))
    .map((c) => ({ ...c, revision: Number(c.name.slice(prefix.length)) }))
    .filter(
      (c) =>
        Number.isSafeInteger(c.revision) &&
        c.revision >= 0 &&
        c.revision <= 4096,
    )
    .sort((a, b) => b.revision - a.revision);
  // A malformed newest envelope never falls back to an older generation.
  return entries[0]
    ? openSession(entries[0].value, handle, entries[0].revision)
    : null;
}
export async function writeReviewerSession(
  response: NextResponse,
  s: ReviewerSession,
  select = false,
) {
  const value = sealSession(s),
    jar = await cookies();
  const maxAge = Math.max(
    1,
    Math.floor((sessionDeadline(s) - Date.now()) / 1000),
  );
  if (select)
    response.cookies.set(reviewerCookie(), s.handle, {
      ...reviewerCookieOptions(),
      maxAge: 8 * 60 * 60,
    });
  response.cookies.set(name(s), value, { ...reviewerCookieOptions(), maxAge });
  const prefix = `${reviewerCookie()}-${s.handle}-`;
  for (const c of jar.getAll())
    if (
      c.name.startsWith(prefix) &&
      Number(c.name.slice(prefix.length)) < s.revision
    )
      response.cookies.set(c.name, "", {
        ...reviewerCookieOptions(),
        maxAge: 0,
      });
}
export async function clearReviewerSession(
  response: NextResponse,
  s?: ReviewerSession | null,
) {
  if (!s) return;
  const prefix = `${reviewerCookie()}-${s.handle}-`;
  for (const c of (await cookies()).getAll())
    if (
      c.name.startsWith(prefix) &&
      Number(c.name.slice(prefix.length)) <= s.revision
    )
      response.cookies.set(c.name, "", {
        ...reviewerCookieOptions(),
        maxAge: 0,
        expires: new Date(0),
      });
  // Never erase a replacement login's selector or newer refresh generation.
}
const flights = new Map<string, Promise<unknown>>();
export async function sessionFlight<T>(
  s: ReviewerSession,
  operation: () => Promise<T>,
): Promise<T> {
  const id = createHash("sha256")
    .update(s.refresh)
    .update(String(s.revision))
    .digest("hex");
  const current = flights.get(id);
  if (current) return current as Promise<T>;
  if (flights.size >= 1000) throw Error("Reviewer unavailable");
  const promise = operation();
  flights.set(id, promise);
  try {
    return await promise;
  } finally {
    if (flights.get(id) === promise) flights.delete(id);
  }
}
