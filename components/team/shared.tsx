"use client";

/** Team screens: shared types, labels and small pieces. */
import { userHasApp } from "@/lib/apps";

export type AppRoles = { crm?: "manager" | "branch" | "sales" | "technician"; invoice?: "accountant" | "sales" | "viewer"; projects?: "manager" | "member"; accounts?: "accountant" | "staff" | "viewer"; hr?: "manager" | "member"; email?: "manager" | "member"; calendar?: "manager" | "member"; inventory?: "manager" | "staff" | "viewer" | "head" | "supervisor" | "store" | "dispatch" | "sales" | "procurement" | "accounts" | "auditor" };
export type Person = {
  id: string; name: string; email: string; role: "admin" | "user"; owner: boolean; active: boolean; totpEnabled: boolean;
  apps: string[] | null; appRoles: AppRoles; phone: string | null; title: string | null; department: string | null;
  managerId: string | null; joinedOn: string | null; lastLoginAt: string | null; createdAt: string;
};

export const roleLabel = (p: Pick<Person, "role" | "owner">) => (p.owner ? "Owner" : p.role === "admin" ? "Admin" : "Member");

/** Roles inside each app, keyed by the app's module id. */
export const APP_ROLES: Record<string, { key: keyof AppRoles; options: { value: string; label: string; hint: string; pack?: string; feature?: string }[] }> = {
  crm: { key: "crm", options: [
    { value: "manager", label: "Manager", hint: "Sees every lead, chat and task" },
    { value: "branch", label: "Branch manager", hint: "Sees every lead in their branches (set in Settings → Branches), and can be given repair jobs like a technician", feature: "branches" },
    { value: "sales", label: "Sales", hint: "Sees only leads assigned to them" },
    { value: "technician", label: "Technician", hint: "Only the repair jobs given to them", pack: "repair" },
  ] },
  projects: { key: "projects", options: [
    { value: "manager", label: "Manager", hint: "Sees and runs every project" },
    { value: "member", label: "Member", hint: "Sees projects they're on and their tasks" },
  ] },
  accounts: { key: "accounts", options: [
    { value: "staff", label: "Staff", hint: "Adds their own expenses with receipts" },
    { value: "accountant", label: "Accountant", hint: "Books, banking, GST, TDS and reports" },
    { value: "viewer", label: "Viewer", hint: "Sees the books and reports, can't change anything" },
  ] },
  inventory: { key: "inventory", options: [
    { value: "manager", label: "Manager", hint: "Items, costs, locations, adjustments and settings" },
    { value: "staff", label: "Store staff", hint: "Records stock in, out and transfers; no costs or adjustments" },
    { value: "viewer", label: "Viewer", hint: "Sees stock, can't change anything" },
    { value: "head", label: "Plant head", hint: "Approves production, inward and dispatch; counts and adjustments", pack: "bottling" },
    { value: "supervisor", label: "Production supervisor", hint: "Enters production runs; no prices", pack: "bottling" },
    { value: "qc", label: "Quality control", hint: "Passes or fails each batch before approval (when QC is on); no prices", pack: "bottling" },
    { value: "store", label: "Store keeper", hint: "Goods receipts (inward) and counts; no prices", pack: "bottling" },
    { value: "dispatch", label: "Dispatch", hint: "Dispatches against orders; no prices", pack: "bottling" },
    { value: "sales", label: "Sales / order desk", hint: "Sales orders and parties", pack: "bottling" },
    { value: "procurement", label: "Procurement", hint: "Suppliers and purchase orders", pack: "bottling" },
    { value: "accounts", label: "Accounts", hint: "Sees everything with prices; invoices dispatches", pack: "bottling" },
    { value: "auditor", label: "Auditor / CA", hint: "Sees everything, changes nothing", pack: "bottling" },
  ] },
  hr: { key: "hr", options: [
    { value: "manager", label: "HR manager", hint: "Staff, attendance, leave approvals and payroll" },
    { value: "member", label: "Staff", hint: "Punches in and out, asks for leave, sees their own payslips" },
  ] },
  email: { key: "email", options: [
    { value: "manager", label: "Email manager", hint: "Every mailbox, connects mailboxes, campaigns, lists and automated emails" },
    { value: "member", label: "Inbox", hint: "Reads and replies in the mailboxes they're added to" },
  ] },
  calendar: { key: "calendar", options: [
    { value: "manager", label: "Calendar manager", hint: "Sees the team's meetings in full and sets up booking pages for anyone" },
    { value: "member", label: "Member", hint: "Own calendar, the team's free and busy times, and their own booking pages" },
  ] },
  invoice: { key: "invoice", options: [
    { value: "accountant", label: "Accountant", hint: "Quotes, invoices, payments and reports" },
    { value: "sales", label: "Sales", hint: "Makes and sends quotes only" },
    { value: "viewer", label: "Viewer", hint: "Can look, can't change anything" },
  ] },
};

export const appRoleLabel = (module: string, p: Pick<Person, "role" | "appRoles">) => {
  if (p.role === "admin") return "Full access";
  const def = APP_ROLES[module];
  const v = def ? p.appRoles[def.key] ?? (def.key === "projects" || def.key === "hr" || def.key === "email" || def.key === "calendar" ? "member" : def.key === "accounts" || def.key === "inventory" ? "staff" : "sales") : "";
  return def?.options.find((o) => o.value === v)?.label ?? "";
};

export const hasApp = (p: Pick<Person, "role" | "apps">, module: string) => userHasApp(p, module);

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
  return (
    <span aria-hidden className="inline-grid place-items-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 font-semibold shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials}</span>
  );
}

export function RoleBadge({ p }: { p: Pick<Person, "role" | "owner"> }) {
  const label = roleLabel(p);
  const cls = p.owner ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : p.role === "admin" ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300" : "bg-muted text-muted-foreground";
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span>;
}

export const fmtWhen = (d: string | null) => (d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "Never");

export const input = "w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";
export const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium disabled:opacity-50";
export const btnPrimary = `${btn} bg-indigo-600 text-white hover:bg-indigo-700`;
export const btnGhost = `${btn} border hover:bg-muted`;

export async function call<T = unknown>(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  try {
    const r = await fetch(url, { method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { error: "Network problem. Try again." } as T & { error?: string } };
  }
}
