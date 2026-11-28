import { createLoginLimiter } from "../admin/rate-limit";
// Bounded, hashed per-process/IP budget. A platform WAF/shared limiter remains
// necessary across instances; never trust a caller-supplied IP off Vercel.
const allowSubmission = createLoginLimiter();
export async function verifyAbuseProtection(
  _request: Request,
): Promise<boolean> {
  return allowSubmission(_request.headers);
}
