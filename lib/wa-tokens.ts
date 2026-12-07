/** {{business}} and {{branch}} in WhatsApp template values: the name the lead's branch trades under, and the branch. */
import { getBrand } from "@/lib/config";
import { getBranch } from "@/lib/branches";
import { sellerFor } from "@/lib/invoice-db";

export function fillBusiness(params: string[], branchId: string | null | undefined): string[] {
  if (!params.some((p) => /\{\{\s*(business|branch)\s*\}\}/.test(p))) return params;
  const branch = getBranch(branchId ?? null);
  const vals: Record<string, string> = { business: sellerFor(branch?.id ?? null).name || getBrand().name, branch: branch?.name ?? "" };
  return params.map((p) => p.replace(/\{\{\s*(business|branch)\s*\}\}/g, (_m, k: string) => vals[k] ?? ""));
}
