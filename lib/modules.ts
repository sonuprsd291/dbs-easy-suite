/**
 * DBS Easy Suite module registry.
 *
 * Core (login, users, contacts, companies, settings, branding, notifications) is always on.
 * Everything else is a module that can be switched on or off per install, stored in the
 * Settings key `modules.enabled` (JSON array of ids). When the key is missing, every
 * available module is on, so existing installs keep working unchanged.
 *
 * To add a product: register it here, give its nav items `module: "<id>"`, and keep its
 * code under its own folders (see docs/ARCHITECTURE.md).
 */
export type ModuleId = "core" | "crm" | "invoice" | "projects" | "accounts" | "inventory" | "hr" | "email" | "calendar" | "paid" | "whatsapp" | "repair" | "bottling";

export type ModuleDef = {
  id: ModuleId;
  name: string;
  tagline: string;
  /** Always on, cannot be switched off */
  core?: boolean;
  /** Built and shippable; false = shown as "coming soon" */
  available: boolean;
  /** A newer app: stays off on installs that never chose their apps, until switched on in Products */
  defaultOff?: boolean;
  /**
   * Industry pack: adds features for one kind of business to an app (`requires`) instead of being an app of its
   * own. Its pages live inside that app, its screens plug into the app's slots (see lib/packs), and it is only on
   * when licensed and switched on: never by default.
   */
  pack?: { requires: ModuleId; business: string; /** Apps this kind of business rarely uses: offered to switch off when the pack is turned on */ unused?: ModuleId[] };
};

export const MODULES: ModuleDef[] = [
  { id: "core", name: "DBS Easy Core", tagline: "Login, team, contacts, companies, settings and branding", core: true, available: true },
  { id: "crm", name: "DBS EasyCRM", tagline: "Leads, pipeline, WhatsApp inbox, tasks and automations", available: true },
  { id: "invoice", name: "DBS Easy Invoice", tagline: "GST quotes, invoices and payment links", available: true },
  { id: "projects", name: "DBS Easy Projects", tagline: "Clients, projects, tasks, time and retainers", available: true },
  { id: "accounts", name: "DBS Easy Accounts", tagline: "Double-entry books, expenses, banking, GST and TDS", available: true },
  { id: "inventory", name: "DBS Easy Inventory", tagline: "Items, stock in every location, transfers and low-stock alerts", available: true, defaultOff: true },
  { id: "hr", name: "DBS Easy HR", tagline: "Staff, attendance with selfie punch-in, leave and payroll with PF, ESI and payslips", available: true, defaultOff: true },
  { id: "email", name: "DBS Easy Email", tagline: "Team inbox for your business mailboxes, email marketing and automated follow-up emails", available: true, defaultOff: true },
  { id: "calendar", name: "DBS Easy Calendar", tagline: "Team calendar, meetings with customers and a booking page they can pick a time on", available: true, defaultOff: true },
  { id: "paid", name: "DBS Easy Ads", tagline: "Google and Meta ad spend, cost per lead from your CRM, and ad changes that wait for your yes", available: true, defaultOff: true },
  { id: "whatsapp", name: "DBS Easy WhatsApp", tagline: "WhatsApp broadcasts to live segments at a set time, opt-in records, and the leads and sales each one brought", available: true, defaultOff: true },
  { id: "repair", name: "Repair Service pack", tagline: "Devices, repair jobs, technicians and job sheets, inside the CRM", available: true,
    pack: { requires: "crm", business: "Repair & service centres", unused: ["projects"] } },
  { id: "bottling", name: "Private Label Plant pack", tagline: "For private-label, white-label and contract packing plants (water, beverages, oil, cosmetics, food): client orders, goods inward, production with wastage and QC, dispatch, live stock and a client portal, inside Inventory", available: true,
    pack: { requires: "inventory", business: "Private-label, white-label & contract packing plants", unused: ["projects"] } },
];

export const isPack = (id: string) => !!MODULES.find((m) => m.id === id)?.pack;
/** The app a pack plugs into (repair → crm); an app returns itself. */
export const parentModule = (id: string): string => MODULES.find((m) => m.id === id)?.pack?.requires ?? id;

export const MODULE_IDS = MODULES.map((m) => m.id);
const AVAILABLE_IDS = MODULES.filter((m) => m.available).map((m) => m.id);
/** With no saved choice, every app is on but no pack: packs are always switched on on purpose */
const DEFAULT_IDS = MODULES.filter((m) => m.available && !m.pack && !m.defaultOff).map((m) => m.id);

/** Turn the stored setting into the list of enabled module ids. Core is always included; a pack needs its app on. */
export function parseEnabled(raw: string | null | undefined): ModuleId[] {
  let ids: ModuleId[] = DEFAULT_IDS;
  if (raw) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) ids = arr.filter((x): x is ModuleId => AVAILABLE_IDS.includes(x));
    } catch { /* keep default */ }
  }
  ids = ids.filter((id) => { const req = MODULES.find((m) => m.id === id)?.pack?.requires; return !req || ids.includes(req); });
  return Array.from(new Set<ModuleId>(["core", ...ids]));
}

export const moduleOn = (enabled: readonly string[], id?: string) => !id || id === "core" || enabled.includes(id);
