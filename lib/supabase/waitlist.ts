import "server-only";
import { database } from "../database/client";
import type { Entry } from "../validation/waitlist";
import { budgetSubject, rpcFailure, BudgetFailure } from "../security/budget";
export async function insertEntry(entry: Entry, headers = new Headers()) {
  let data;
  try {
    const sql = database("public");
    data = (
      await sql`select website_private.submit_waitlist(${sql.json(entry)},${budgetSubject("waitlist_register", headers)}) as result`
    )[0]?.result;
  } catch (error) {
    throw rpcFailure(error);
  }
  if (data?.status !== "received" || Object.keys(data).length !== 1)
    throw new BudgetFailure(503);
  return { code: undefined };
}
