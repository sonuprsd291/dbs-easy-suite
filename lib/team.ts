/** Team: input checks for people's profiles and their roles inside each app. */
import { ACCOUNTS_ROLES, CALENDAR_ROLES, CRM_ROLES, EMAIL_ROLES, HR_ROLES, INVENTORY_ROLES, INVOICE_ROLES, PROJECT_ROLES, type AppRoles } from "@/lib/db";

export const ROLE_LABEL = { owner: "Owner", admin: "Admin", user: "Member" } as const;

/** Only valid roles survive; missing ones fall back to Sales when read. */
export function cleanAppRoles(v: unknown): AppRoles {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: AppRoles = {};
  if ((CRM_ROLES as readonly string[]).includes(o.crm as string)) out.crm = o.crm as AppRoles["crm"];
  if ((INVOICE_ROLES as readonly string[]).includes(o.invoice as string)) out.invoice = o.invoice as AppRoles["invoice"];
  if ((PROJECT_ROLES as readonly string[]).includes(o.projects as string)) out.projects = o.projects as AppRoles["projects"];
  if ((ACCOUNTS_ROLES as readonly string[]).includes(o.accounts as string)) out.accounts = o.accounts as AppRoles["accounts"];
  if ((INVENTORY_ROLES as readonly string[]).includes(o.inventory as string)) out.inventory = o.inventory as AppRoles["inventory"];
  if ((HR_ROLES as readonly string[]).includes(o.hr as string)) out.hr = o.hr as AppRoles["hr"];
  if ((EMAIL_ROLES as readonly string[]).includes(o.email as string)) out.email = o.email as AppRoles["email"];
  if ((CALENDAR_ROLES as readonly string[]).includes(o.calendar as string)) out.calendar = o.calendar as AppRoles["calendar"];
  return out;
}

type Profile = { phone?: string | null; title?: string | null; department?: string | null; managerId?: string | null; joinedOn?: string | null };

/** Optional profile fields from a request body. Undefined = not sent (leave as is); "" = clear. */
export function cleanProfile(b: Record<string, unknown>): { data: Profile } | { error: string } {
  const data: Profile = {};
  const s = (k: keyof Profile, max: number) => {
    if (b[k] === undefined) return;
    data[k] = typeof b[k] === "string" && (b[k] as string).trim() ? (b[k] as string).trim().slice(0, max) : null;
  };
  s("phone", 40); s("title", 80); s("department", 80); s("managerId", 40); s("joinedOn", 10);
  if (data.joinedOn && !/^\d{4}-\d{2}-\d{2}$/.test(data.joinedOn)) return { error: "Joining date must be a date" };
  return { data };
}
