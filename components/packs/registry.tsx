"use client";

/**
 * Industry packs, browser side. A pack never edits base screens: it lists what it adds to each slot below,
 * and the base screens render whatever the switched-on packs list. Turn a pack off and its slots are simply empty.
 *
 * Slots:
 *   nav          items in an app's sidebar (inside that app, e.g. the CRM)
 *   leadTabs     tabs on the lead page, next to Activity / WhatsApp / Tasks
 *   leadHeader   small badges under the lead's name
 *   homeCards    cards on the Home dashboard
 *   settings     sections in an app's settings page
 *   roleHome     where a pack-only role lands (e.g. Technician → Repair jobs)
 *   billing      what to put on a new invoice / quote made from a lead (e.g. its unbilled repairs), and where to link it
 *   easy         Easy mode: the sidebar items kept for people on the simple screens (the pack's own pages always stay)
 *   mobileMenu   the phone's bottom bar per app while the pack is on (until the business arranges its own)
 *   words        what things are called while the pack is on (Lead → Customer)
 *   hideNav      base sidebar items the pack replaces, hidden for everyone but admins while it is on
 */
import { useMemo, type ComponentType } from "react";
import type { LucideIcon } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { useCurrentUser } from "@/components/auth/use-current-user";
import type { AppId } from "@/lib/apps";
import { repairPack } from "./repair/pack";
import { bottlingPack } from "./bottling/pack";
import { setWords } from "@/lib/words";

export type SlotLead = { id: string; name: string; phone?: string | null; email?: string | null; company?: string | null; assignedTo?: string | null };

export type PackClient = {
  id: string;
  app: AppId;
  /** Pages this pack owns; they open only while the pack is on */
  paths: string[];
  nav?: { icon: LucideIcon; label: string; href: string; admin?: boolean; /** also shown to this CRM role, which sees nothing else */ role?: string; /** section heading in the app's menu */ group?: string; /** shown only to these people (admins always see it) */ visible?: (user: { role: string; appRoles?: Record<string, string | undefined> }) => boolean }[];
  leadTabs?: { key: string; label: string; icon: LucideIcon; Component: ComponentType<{ lead: SlotLead; onChanged: () => void }> }[];
  leadHeader?: ComponentType<{ lead: SlotLead }>;
  homeCards?: ComponentType[];
  settings?: { scope: "crm" | "invoice" | "core"; group: string; blurb: string; items: { id: string; label: string; Component: ComponentType; /** Settings group it joins (e.g. "sales"); omitted = its own group */ hub?: string }[] };
  /** A role that only exists because of this pack, and the page it starts on */
  roleHome?: { app: AppId; role: string; home: string; paths: string[] };
  easy?: { nav: string[] };
  mobileMenu?: Partial<Record<AppId, string[]>>;
  words?: Words;
  hideNav?: string[];
  billing?: (leadId: string) => Promise<{ lines: { description: string; qty: number; rate: number }[]; notes?: string; linkUrl?: string } | null>;
};

/** Base word → this business's word (both "Lead" and "lead", "Leads" and "leads") */
export type Words = Partial<Record<"Lead" | "Leads", string>>;

export const PACKS: PackClient[] = [repairPack, bottlingPack];

/** The phone bar a switched-on pack sets for an app (used until the business saves its own arrangement) */
export function packMobileBar(modules: readonly string[], app: AppId): string[] | null {
  for (const p of activePacks(modules)) if (p.mobileMenu?.[app]?.length) return p.mobileMenu[app]!;
  return null;
}

const under = (path: string, p: string) => path === p || path.startsWith(p + "/");
/** The pack that owns a page, if any */
export const packOfPath = (path: string) => PACKS.find((p) => p.paths.some((x) => under(path, x))) ?? null;

export const activePacks = (modules: readonly string[]) => PACKS.filter((p) => modules.includes(p.id));
/** False when a switched-on pack replaces this base menu item (admins still see it, unless allUsers: e.g. the plant pack in simple mode) */
export const packHidesOk = (href: string, modules: readonly string[], user: { role: string } | null | undefined, allUsers = false) => !user || (user.role === "admin" && !allUsers) || !activePacks(modules).some((p) => p.hideNav?.includes(href));

/** The packs switched on for this workspace (licensed and turned on in Products). */
export function usePacks(): PackClient[] {
  const { modules } = usePublicConfig();
  return useMemo(() => activePacks(modules), [modules]);
}

/** A pack-only role (Technician) sees only the pages its pack lists, and starts on its home. */
export function packRoleHome(modules: readonly string[], user: { role: string; appRoles?: Record<string, string | undefined> } | null | undefined) {
  if (!user || user.role === "admin") return null;
  for (const p of activePacks(modules)) {
    const r = p.roleHome;
    if (r && user.appRoles?.[r.app] === r.role) return { ...r, allows: (path: string) => r.paths.some((x) => under(path, x)) };
  }
  return null;
}

/** Is this person on the simple screens? (a switched-on pack lists their role in Easy mode; admins never are) */
export function easyFor(modules: readonly string[], easy: Record<string, string[]> | undefined, user: { role: string; appRoles?: Record<string, string | undefined> } | null | undefined) {
  if (!user || user.role === "admin") return null;
  for (const p of activePacks(modules)) {
    const role = user.appRoles?.[p.app] ?? (p.app === "crm" ? "sales" : "");
    if (p.easy && easy?.[p.id]?.includes(role)) return p;
  }
  return null;
}
/** Apply the switched-on packs' words (Lead → Customer) before the screens below render */
export function useApplyWords() {
  const { modules } = usePublicConfig();
  setWords(activePacks(modules).find((p) => p.words)?.words);
}

export function useEasyMode(): boolean {
  const { modules, easy } = usePublicConfig();
  const { user } = useCurrentUser();
  return !!easyFor(modules, easy, user as never);
}
