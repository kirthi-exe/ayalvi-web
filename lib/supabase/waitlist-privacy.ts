import "server-only";
import { createHash } from "node:crypto";
import { database } from "../database/client";
import { protectedProof, type Purpose } from "../email/proof";
import { budgetSubject, rpcFailure, BudgetFailure } from "../security/budget";
export type { Purpose } from "../email/proof";
export async function prepareProof(
  email: string,
  purpose: Purpose,
  headers = new Headers(),
) {
  try {
    const sql = database("public");
    const request = {
      email: email.trim().toLowerCase(),
      purpose,
      ...protectedProof(purpose),
    };
    const data = (
      await sql`select website_private.request_proof(${sql.json(request)},${budgetSubject("mailbox_issue", headers)}) as result`
    )[0]?.result;
    if (data?.status !== "received" || Object.keys(data).length !== 1)
      throw new BudgetFailure(503);
  } catch (error) {
    throw error instanceof BudgetFailure ? error : rpcFailure(error);
  }
}
export async function consumeProof(
  token: string,
  purpose: Purpose,
  headers = new Headers(),
) {
  try {
    const sql = database("public");
    const hash = createHash("sha256").update(token).digest("hex");
    await sql`select website_private.consume_proof(${purpose},${hash},${budgetSubject("mailbox_verify", headers)})`;
  } catch (error) {
    throw rpcFailure(error);
  }
}
