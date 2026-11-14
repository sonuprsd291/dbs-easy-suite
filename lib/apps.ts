/** The apps in the suite. Each has its own dashboard and sidebar; contacts, team and settings are shared. */
export type AppId = "crm" | "invoice";

export const APPS: { id: AppId; name: string; short: string; tagline: string; home: string; module: string; prefixes: string[] }[] = [
  { id: "crm", name: "DBS EasyCRM", short: "CRM", tagline: "Leads, pipeline, WhatsApp inbox and follow-ups", home: "/pipeline", module: "crm",
    prefixes: ["/today", "/dashboard", "/pipeline", "/leads", "/tasks", "/inbox", "/automations"] },
  { id: "invoice", name: "DBS Easy Invoice", short: "Billing", tagline: "GST quotes, invoices and payments", home: "/billing", module: "invoice",
    prefixes: ["/billing", "/invoices"] },
];

const hit = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + "/");

/** Which app a page belongs to. Shared pages (contacts, settings, team) return the last app used, passed in as `fallback`. */
export function appOf(pathname: string, fallback: AppId = "crm"): AppId {
  return APPS.find((a) => a.prefixes.some((p) => hit(pathname, p)))?.id ?? fallback;
}

export const enabledApps = (modules: readonly string[]) => APPS.filter((a) => modules.includes(a.module));
