import "server-only";
import { createClient } from "@supabase/supabase-js";
import { isAdmin } from "./auth";
import { backendFetch } from "../supabase/transport";
import { parseStatusAction, type StatusAction } from "./transitions";
import { budgetSubject, BudgetFailure, rpcFailure } from "../security/budget";
export async function applyStatusAction(
  action: StatusAction,
  headers = new Headers(),
) {
  if (!(await isAdmin()) || !parseStatusAction(action)) return false;
  try {
    const url = process.env.SUPABASE_URL,
      key = process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) throw new BudgetFailure(503);
    const client = createClient(url, key, {
      global: { fetch: backendFetch },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const { data, error } = await client.rpc("admin_transition_waitlist", {
      p_action: action,
      p_subject_hash: budgetSubject("admin_write", headers),
    });
    if (error && !["P0001", "40001", "22023"].includes(error.code))
      throw rpcFailure(error);
    return !error && typeof data?.changed === "number";
  } catch (error) {
    throw error instanceof BudgetFailure ? error : new BudgetFailure(503);
  }
}
