"use client";

/** Repair Service pack: everything it adds to the base, slot by slot. */
import { Wrench } from "lucide-react";
import type { PackClient } from "@/components/packs/registry";
import { LeadDevicesTab, LeadRepairBadge } from "./lead-devices";
import { RepairHomeCard, RepairSettingsCard } from "./cards";
import { unbilledFor } from "./common";

export const repairPack: PackClient = {
  id: "repair",
  app: "crm",
  paths: ["/crm/repair"],
  nav: [{ icon: Wrench, label: "Repair jobs", href: "/crm/repair", role: "technician" }],
  leadTabs: [{ key: "devices", label: "Devices", icon: Wrench, Component: LeadDevicesTab }],
  leadHeader: LeadRepairBadge,
  homeCards: [RepairHomeCard],
  settings: { scope: "crm", group: "Repair Service pack", blurb: "Repair jobs, technicians and job sheets", items: [{ id: "repair", label: "Repair jobs", Component: RepairSettingsCard }] },
  roleHome: { app: "crm", role: "technician", home: "/crm/repair", paths: ["/crm/repair"] },
  // Easy mode keeps: Today, Pipeline, Tasks, WhatsApp and Team Chat (plus Repair jobs)
  billing: unbilledFor,
  easy: { nav: ["/crm/today", "/crm/pipeline", "/crm/tasks", "/crm/inbox", "/team-chat"] },
};
