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
export type ModuleId = "core" | "crm" | "invoice" | "projects" | "accounts" | "inventory";

export type ModuleDef = {
  id: ModuleId;
  name: string;
  tagline: string;
  /** Always on, cannot be switched off */
  core?: boolean;
  /** Built and shippable; false = shown as "coming soon" */
  available: boolean;
};

export const MODULES: ModuleDef[] = [
  { id: "core", name: "DBS Easy Core", tagline: "Login, team, contacts, companies, settings and branding", core: true, available: true },
  { id: "crm", name: "DBS EasyCRM", tagline: "Leads, pipeline, WhatsApp inbox, tasks and automations", available: true },
  { id: "invoice", name: "DBS Easy Invoice", tagline: "GST quotes, invoices and payment links", available: true },
  { id: "projects", name: "DBS Easy Projects", tagline: "Clients, projects, tasks, time and retainers", available: true },
  { id: "accounts", name: "DBS Easy Accounts", tagline: "Double-entry books, expenses, banking, GST and TDS", available: true },
  { id: "inventory", name: "DBS Easy Inventory", tagline: "Products, stock and purchase orders", available: false },
];

export const MODULE_IDS = MODULES.map((m) => m.id);
const AVAILABLE_IDS = MODULES.filter((m) => m.available).map((m) => m.id);

/** Turn the stored setting into the list of enabled module ids. Core is always included. */
export function parseEnabled(raw: string | null | undefined): ModuleId[] {
  let ids: ModuleId[] = AVAILABLE_IDS;
  if (raw) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) ids = arr.filter((x): x is ModuleId => AVAILABLE_IDS.includes(x));
    } catch { /* keep default */ }
  }
  return Array.from(new Set<ModuleId>(["core", ...ids]));
}

export const moduleOn = (enabled: readonly string[], id?: string) => !id || id === "core" || enabled.includes(id);
