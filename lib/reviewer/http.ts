import "server-only";
import { readBoundedBody } from "../security/body";
export async function readSmallBody(request: Request, limit = 4096) {
  const result = await readBoundedBody(request, limit);
  return result.status === 200 ? result.text : null;
}
export function privateReply(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
}
