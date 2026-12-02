import { readBoundedBody } from "@/lib/security/body";
import { isAdmin } from "@/lib/admin/auth";
import { sameOrigin } from "@/lib/admin/http";
import { parseStatusAction } from "@/lib/admin/transitions";
import { applyStatusAction } from "@/lib/admin/mutations";
import { BudgetFailure } from "@/lib/security/budget";
export const runtime = "nodejs";
const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function POST(request: Request) {
  if (!(await isAdmin()))
    return reply({ message: "Sign in to continue." }, 401);
  if (!sameOrigin(request))
    return reply({ message: "Request not permitted." }, 403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return reply({ message: "Invalid action." }, 400);
  try {
    const body = await readBoundedBody(request, 8192);
    if (body.status !== 200)
      return reply({ message: "Invalid action." }, body.status);
    let input: unknown;
    try {
      input = JSON.parse(body.text);
    } catch {
      return reply({ message: "Invalid action." }, 400);
    }
    const action = parseStatusAction(input);
    if (!action) return reply({ message: "Invalid action." }, 400);
    if (!(await applyStatusAction(action, request.headers)))
      return reply(
        { message: "Could not update the selection. Refresh and try again." },
        409,
      );
    return reply({ success: true });
  } catch (error) {
    if (error instanceof BudgetFailure && error.status === 429) {
      const response = reply(
        { message: "Please wait before trying again." },
        429,
      );
      response.headers.set("Retry-After", String(error.retryAfter));
      return response;
    }
    return reply(
      { message: "Could not update the selection. Refresh and try again." },
      503,
    );
  }
}
