import { createLoginLimiter } from "../admin/rate-limit";
// Coarse, independent parsing guards. Business quotas are enforced by SQL.
const limits = { client: 60, global: 600 };
const guards = {
  waitlist_register: createLoginLimiter(Date.now, limits),
  mailbox_issue: createLoginLimiter(Date.now, limits),
  mailbox_verify: createLoginLimiter(Date.now, limits),
};
export async function verifyAbuseProtection(
  _request: Request,
  operation: keyof typeof guards = "waitlist_register",
): Promise<boolean> {
  return guards[operation](_request.headers);
}
