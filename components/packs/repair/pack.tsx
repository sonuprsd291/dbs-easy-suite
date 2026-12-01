"use client";

/** Repair Service pack: everything it adds to the base, slot by slot. */
import { Wrench } from "lucide-react";
import type { PackClient } from "@/components/packs/registry";
import { LeadDevicesTab, LeadRepairBadge } from "./lead-devices";
import { RepairHomeCard, RepairSettingsCard } from "./cards";
import { unbilledFor } from "./common";
import { RepairBranchesSettings } from "./branches-settings";

export const repairPack: PackClient = {
  id: "repair",
  app: "crm",
  paths: ["/crm/repair"],
  nav: [{ icon: Wrench, label: "Repair jobs", href: "/crm/repair", role: "technician", group: "Service" }],
  leadTabs: [{ key: "devices", label: "Devices", icon: Wrench, Component: LeadDevicesTab }],
  leadHeader: LeadRepairBadge,
  homeCards: [RepairHomeCard],
  settings: { scope: "crm", group: "Repair Service pack", blurb: "Repair jobs, technicians and job sheets", items: [{ id: "repair", label: "Repair jobs", Component: RepairSettingsCard, hub: "sales" }, { id: "branches", label: "Branches", Component: RepairBranchesSettings, hub: "business" }] },
  roleHome: { app: "crm", role: "technician", home: "/crm/repair", paths: ["/crm/repair"] },
  // Easy mode keeps: Today, Pipeline, Tasks, WhatsApp and Team Chat (plus Repair jobs)
  billing: unbilledFor,
  mobileMenu: { crm: ["/crm/today", "/crm/repair", "/crm/inbox", "/crm/pipeline"] },
  words: { Lead: "Customer", Leads: "Customers" },
  easy: { nav: ["/crm/today", "/crm/pipeline", "/crm/tasks", "/crm/inbox", "/team-chat"] },
};
