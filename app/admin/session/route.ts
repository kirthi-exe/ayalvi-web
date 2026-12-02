import { adminRedirect, readPassword, sameOrigin } from "@/lib/admin/http";
import { allowLoginAttempt } from "@/lib/admin/rate-limit";
import { consumeAdmission, BudgetFailure } from "@/lib/security/budget";
import { formFailure } from "@/lib/security/form-failure";
import {
  matchesPassword,
  createSession,
  cookieName,
  cookieOptions,
} from "@/lib/admin/session";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const rejected = () => adminRedirect(request, "/admin/login?error=1");
  if (!sameOrigin(request)) return rejected();
  if (!allowLoginAttempt(request.headers))
    return formFailure(new BudgetFailure(429, 900), "/admin/login");
  const password = await readPassword(request);
  if (password === null) return rejected();
  try {
    await consumeAdmission("admin_login", request.headers);
  } catch (error) {
    return formFailure(error, "/admin/login");
  }
  if (!matchesPassword(password)) return rejected();
  const response = adminRedirect(request, "/admin/waitlist");
  response.cookies.set(cookieName(), createSession(), cookieOptions());
  return response;
}
