import "server-only";
import { database } from "../database/client";
import { isAdmin } from "./auth";
import { parseStatusAction, type StatusAction } from "./transitions";
import { budgetSubject, BudgetFailure, rpcFailure } from "../security/budget";
export async function applyStatusAction(
  action: StatusAction,
  headers = new Headers(),
) {
  if (!(await isAdmin()) || !parseStatusAction(action)) return false;
  try {
    const sql = database("admin");
    const data = (
      await sql`select website_private.transition(${sql.json(action)},${budgetSubject("admin_write", headers)}) as result`
    )[0]?.result;
    return typeof data?.changed === "number";
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      ["P0001", "40001", "22023"].includes(String(error.code))
    )
      return false;
    throw error instanceof BudgetFailure ? error : rpcFailure(error);
  }
}
