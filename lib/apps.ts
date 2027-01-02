import { parentModule } from "@/lib/modules";

/** The apps in the suite. Each has its own dashboard and sidebar; contacts, team and settings are shared. */
export type AppId = "crm" | "invoice" | "projects" | "accounts" | "inventory" | "hr" | "email" | "calendar" | "whatsapp";

export const APPS: { id: AppId; name: string; short: string; tagline: string; home: string; module: string; prefixes: string[]; /** Its own installed app: icon colour */ color: string }[] = [
  { id: "crm", name: "DBS EasyCRM", short: "CRM", tagline: "Leads, pipeline, WhatsApp inbox and follow-ups", home: "/crm/pipeline", module: "crm",
    prefixes: ["/crm"], color: "#4f46e5" },
  { id: "invoice", name: "DBS Easy Invoice", short: "Billing", tagline: "GST quotes, invoices and payments", home: "/invoicing", module: "invoice",
    prefixes: ["/invoicing"], color: "#0d9488" },
  { id: "projects", name: "DBS Easy Projects", short: "Projects", tagline: "Clients, projects, tasks and time", home: "/projects", module: "projects",
    prefixes: ["/projects"], color: "#d97706" },
  { id: "accounts", name: "DBS Easy Accounts", short: "Accounts", tagline: "Books, expenses, banking, GST and TDS", home: "/accounts", module: "accounts",
    prefixes: ["/accounts"], color: "#7c3aed" },
  { id: "inventory", name: "DBS Easy Inventory", short: "Inventory", tagline: "Items, stock, locations and transfers", home: "/inventory", module: "inventory",
    prefixes: ["/inventory"], color: "#9333ea" },
  { id: "hr", name: "DBS Easy HR", short: "HR", tagline: "Attendance, leave and payroll", home: "/hr", module: "hr",
    prefixes: ["/hr"], color: "#db2777" },
  { id: "email", name: "DBS Easy Email", short: "Email", tagline: "Team inbox, campaigns and follow-up emails", home: "/email", module: "email",
    prefixes: ["/email"], color: "#0284c7" },
  { id: "calendar", name: "DBS Easy Calendar", short: "Calendar", tagline: "Meetings, team schedule and booking pages", home: "/calendar", module: "calendar",
    prefixes: ["/calendar"], color: "#0e7490" },
  { id: "whatsapp", name: "DBS Easy WhatsApp", short: "WhatsApp", tagline: "Broadcasts, automated messages and opt-ins", home: "/whatsapp", module: "whatsapp",
    prefixes: ["/whatsapp"], color: "#16a34a" },
];

const hit = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + "/");

/** The app icons' version: bump when public/pwa is redrawn, so browsers and phones fetch the new pictures. */
export const APP_ICON_V = "3";
/** An app's browser tab icon: its symbol without the white tile, so it's clear at 16px */
export const tabIcon = (id: AppId) => `/pwa/${id}-tab.png?v=${APP_ICON_V}`;

/** Which app a page belongs to. Shared pages (contacts, settings, team) return the last app used, passed in as `fallback`. */
export function appOf(pathname: string, fallback: AppId = "crm"): AppId {
  return APPS.find((a) => a.prefixes.some((p) => hit(pathname, p)))?.id ?? fallback;
}

export const enabledApps = (modules: readonly string[]) => APPS.filter((a) => modules.includes(a.module));

/** Apps that message every customer, which "every app" doesn't cover: a member gets these only when an admin ticks them */
export const ASK_FIRST: readonly string[] = ["whatsapp"];

/** Can this person open an app? Admins: always. `apps` null = every app except ASK_FIRST. A pack follows its app (repair → crm). */
export function userHasApp(user: { role: string; apps?: string[] | null } | null | undefined, module: string): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (!user.apps) return !ASK_FIRST.includes(module);
  return user.apps.includes(parentModule(module));
}

/** Apps that are switched on AND this person may open. */
export const appsForUser = (modules: readonly string[], user: { role: string; apps?: string[] | null } | null | undefined) =>
  enabledApps(modules).filter((a) => userHasApp(user, a.module));

/** API areas that belong to one app. Anything not listed is shared (contacts, settings, team, notifications…). */
const API_APP: [string, string][] = [
  ["/api/repair", "repair"],
  ["/api/bottling", "bottling"],
  ["/api/invoices", "invoice"],
  ["/api/projects", "projects"],
  ["/api/accounts", "accounts"],
  ["/api/inventory", "inventory"],
  ["/api/hr", "hr"],
  ["/api/email", "email"],
  ["/api/cal", "calendar"],
  ["/api/wa", "whatsapp"], // the CRM's chats and WhatsApp connection stay under /api/whatsapp
  ["/api/inbound-key", "crm"],
  ...["leads", "tasks", "pipeline", "stages", "whatsapp", "social", "automations", "dashboard", "today", "game", "templates", "conversions", "meta", "attachments", "custom-fields", "tags", "paid"].map((p): [string, string] => [`/api/${p}`, "crm"]),
];
export const apiApp = (path: string) => API_APP.find(([p]) => path === p || path.startsWith(p + "/"))?.[1] ?? null;

/** Clean an app list from a request: known app modules only. Returns undefined when not a list. */
export function cleanAppList(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const known = APPS.map((a) => a.module);
  return [...new Set(v.filter((x): x is string => typeof x === "string" && known.includes(x)))];
}

/** The app a page belongs to, or null for shared pages (home, contacts, settings…) */
export const appAt = (pathname: string) => APPS.find((a) => a.prefixes.some((p) => hit(pathname, p)))?.id ?? null;
