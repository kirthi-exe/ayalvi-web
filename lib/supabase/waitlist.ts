import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Entry } from "../validation/waitlist";
import { backendFetch } from "./transport";
import { budgetSubject, rpcFailure, BudgetFailure } from "../security/budget";
export async function insertEntry(entry: Entry, headers = new Headers()) {
  const url = process.env.SUPABASE_URL,
    key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Waitlist configuration unavailable");
  const db = createClient(url, key, {
    global: { fetch: backendFetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("submit_waitlist_private", {
    p_entry: entry,
    p_subject_hash: budgetSubject("waitlist_register", headers),
  });
  if (error) throw rpcFailure(error);
  if (data?.status !== "received" || Object.keys(data).length !== 1)
    throw new BudgetFailure(503);
  return { code: undefined };
}
