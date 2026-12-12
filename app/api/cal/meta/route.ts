import { NextRequest, NextResponse, connection } from "next/server";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { isMailConfigured } from "@/lib/mailer";
import { calPeople, requireCal } from "@/lib/calendar-api";
import { hoursOf } from "@/lib/calendar-db";

/** What the Calendar screens need first: role, the team, my working hours and which other apps can show dates. */
export async function GET(req: NextRequest) {
  await connection();
  const g = requireCal(req);
  if ("error" in g) return g.error;
  const mods = enabledModules();
  const has = (m: string) => mods.includes(m as never) && userHasApp(g.user, m);
  const invoiceAccountant = has("invoice") && (g.user.role === "admin" || (g.user.appRoles?.invoice ?? "sales") === "accountant");
  return NextResponse.json({
    role: g.role, me: { id: g.user.id, name: g.user.name }, people: calPeople(), hours: hoursOf(g.user.id), mail: isMailConfigured(),
    layers: [
      ...(has("crm") ? [{ id: "crm", label: "CRM follow-ups and tasks" }] : []),
      ...(has("projects") ? [{ id: "projects", label: "Project tasks and deadlines" }] : []),
      ...(mods.includes("hr") ? [{ id: "hr", label: "Holidays and leave" }] : []),
      ...(invoiceAccountant ? [{ id: "invoice", label: "Invoice due dates" }] : []),
    ],
  });
}
