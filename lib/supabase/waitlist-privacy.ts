import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";
import { backendFetch } from "./transport";
import { budgetSubject, rpcFailure } from "../security/budget";
export type Purpose = "unsubscribe" | "delete";
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
function db() {
  const url = process.env.SUPABASE_URL,
    key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw Error("Privacy workflow unavailable");
  return createClient(url, key, {
    global: { fetch: backendFetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export async function prepareProof(
  email: string,
  purpose: Purpose,
  headers = new Headers(),
) {
  const token = randomBytes(32).toString("base64url");
  const { data, error } = await db().rpc("prepare_waitlist_mailbox_proof", {
    requested_email: email,
    requested_purpose: purpose,
    requested_hash: digest(token),
    p_subject_hash: budgetSubject("mailbox_issue", headers),
  });
  if (error) throw rpcFailure(error);
  if (typeof data !== "boolean") throw Error("Privacy workflow unavailable");
  return data ? token : null;
}
export async function consumeProof(
  token: string,
  purpose: Purpose,
  headers = new Headers(),
) {
  const { error } = await db().rpc("consume_waitlist_mailbox_proof", {
    requested_purpose: purpose,
    requested_hash: digest(token),
    p_subject_hash: budgetSubject("mailbox_verify", headers),
  });
  if (error) throw rpcFailure(error);
}
