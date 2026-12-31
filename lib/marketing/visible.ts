import type { PublicUser } from "@/lib/db";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { noResults, type Results } from "./attribution";

/** Lead results only for people who may open the CRM, money only for people who may open Billing. Null = not shown. */
export function visibleResults(u: PublicUser, r: Results = noResults()) {
  const mods = enabledModules() as string[], can = (app: string) => mods.includes(app) && userHasApp(u, app);
  const crm = can("crm"), billing = can("invoice");
  return { leads: crm ? r.leads : null, won: crm ? r.won : null, wonValue: crm ? r.wonValue : null, sales: billing ? r.sales : null, revenue: billing ? r.revenue : null };
}
