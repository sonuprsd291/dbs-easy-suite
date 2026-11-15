/** Who may open or change a bill: accountants and viewers see all; staff only expenses they added. */
import type { Bill } from "@/lib/accounts-db";
import type { AccountsRole } from "@/lib/accounts-api";

export const canSeeBill = (role: AccountsRole, userId: string, b: Pick<Bill, "kind" | "createdBy">) => role !== "staff" || (b.kind === "expense" && b.createdBy === userId);
export const canEditBill = (role: AccountsRole, userId: string, b: Pick<Bill, "kind" | "createdBy">) => role === "accountant" || (role === "staff" && b.kind === "expense" && b.createdBy === userId);
