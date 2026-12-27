"use client";

import { FormSkeleton } from "@/components/ui/skeletons";
import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { refreshPublicConfig } from "@/components/auth/use-public-config";
import { ConversionTools } from "@/components/settings/conversion-tools";
import { WebsiteTracking } from "@/components/settings/website-tracking";
import { MarketingHubKey } from "@/components/settings/marketing-hub-key";
import { UpdateCard } from "@/components/settings/updates";
import { SetupChecklist, SetupGuide, connectionStatus } from "@/components/settings/setup-guide";
import { InvoiceSettings } from "@/components/invoices/invoice-settings";
import { ModulesCard } from "@/components/settings/modules-card";
import { LicenceCard } from "@/components/settings/licence-card";
import { SoundCard } from "@/components/settings/sound-card";
import { GstLookupCard } from "./gst-lookup-card";
import { AiKeyCard } from "./ai-key-card";
import { AiAutoCard } from "./ai-auto-card";
import { AiKnowledgeCard } from "./ai-knowledge-card";
import { usePacks } from "@/components/packs/registry";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { BranchesCard } from "./branches-card";
import { RulesPage } from "@/components/automations/rules-page";
import { GoalsCard } from "@/components/settings/goals-card";
import { LeadAssignment } from "@/components/settings/lead-assignment";
import { FieldRules } from "@/components/settings/field-rules";
import { CustomFieldsManager } from "@/components/settings/custom-fields";
import { WhatsAppTemplatesCard } from "@/components/settings/wa-templates";
import { WhatsAppAutoRepliesCard } from "@/components/settings/wa-auto-replies";
import { MobileMenuCard } from "@/components/settings/mobile-menu-card";
import { WhatsAppFlowCard } from "@/components/settings/wa-flow-card";
import { WhatsAppProfileCard } from "@/components/settings/wa-profile";
import { WhatsAppOfficeHoursCard } from "@/components/settings/wa-office-hours";
import { EmailLogCard } from "@/components/settings/email-log";
import { WhatsAppHistoryCard } from "@/components/settings/wa-history";
import { AuditCard, BackupCard, DemoCard, ImportExportCard, MetaMappingCard, MetaSyncCard, TemplatesCard } from "@/components/settings/data-tools";
import { SocialInboxCard } from "./social-card";
import { TeamList } from "@/components/team/team-list";
import { ProjectsSettings } from "@/components/projects/projects-settings";
import { InventorySettings } from "@/components/inventory/settings";
import { GeneralSettings as AccountsBooks } from "@/components/accounts/settings";
import { ImportBooks } from "@/components/accounts/migrate";
import { HrSettings } from "@/components/hr/settings";
import { ConnectCards, WhatsAppConnectCard, linkedInTabOn, useConnectStatus } from "./easy-connect";

// ── Types ─────────────────────────────────────────────────────────────────────

interface FieldDef {
  key: string;
  label: string;
  placeholder?: string;
  sensitive?: boolean;
  type?: "text" | "color" | "email" | "url";
  hint?: string;
}

type TabId = `pack:${string}` | "overview" | "mobilemenu" | "team" | "goals" | "general" | "data" | "assignment" | "meta" | "google" | "whatsapp" | "notifications" | "tracking" | "invoice" | "fields" | "automations" | "gst" | "ai" | "signin" | "social" | "projects" | "inventory" | "accounts" | "hr" | "linkedin";

type Item = { id: TabId; label: string; keywords?: string; module?: string };
type Group = { id: string; label: string; blurb: string; module?: string; items: Item[] };

/**
 * One settings hub for every app, grouped by what you're trying to do. A group or item tied to an app
 * (module) or industry pack shows only once that is added. Pack items say which group they join (`hub`).
 */
const HUB: Group[] = [
  { id: "overview", label: "Overview", blurb: "What's set up and what's left", items: [{ id: "overview", label: "Overview", keywords: "setup checklist licence license products apps modules update version" }] },
  { id: "business", label: "Business", blurb: "Who you are, on screen and on paper", items: [
    { id: "general", label: "Company profile", keywords: "name logo brand colour color address gstin gst pan bank upi signature tax compliance e-invoice" },
  ] },
  { id: "people", label: "People", blurb: "Your team and what they see", items: [
    { id: "team", label: "Team", keywords: "users people staff roles access invite password" },
    { id: "mobilemenu", label: "Mobile menu", keywords: "phone bottom bar navigation" },
  ] },
  { id: "sales", label: "Sales", blurb: "Leads, pipeline and follow-ups", module: "crm", items: [
    { id: "fields", label: "Pipeline & fields", keywords: "custom fields required rules stages" },
    { id: "assignment", label: "Lead assignment", keywords: "round robin owner routing pin branch one open lead" },
    { id: "goals", label: "Goals & rewards", keywords: "targets points game leaderboard" },
  ] },
  { id: "messaging", label: "Messaging", blurb: "Channels your customers reach you on", items: [
    { id: "whatsapp", label: "WhatsApp", keywords: "cloud api auto reply welcome keyword stop question flow office hours out of office templates history" },
    { id: "social", label: "Instagram & Facebook", keywords: "dm messenger comments social inbox page" },
    { id: "notifications", label: "Email & push", keywords: "smtp mail push notifications vapid sound alert" },
  ] },
  { id: "billing", label: "Billing", blurb: "Quotes, invoices and payments", module: "invoice", items: [
    { id: "invoice", label: "Invoice numbering", keywords: "prefix series number due days terms notes quote" },
  ] },
  { id: "projects", label: "Projects", blurb: "Boards and templates", module: "projects", items: [{ id: "projects", label: "Projects", keywords: "board columns templates" }] },
  { id: "inventory", label: "Inventory", blurb: "Stock rules and connected apps", module: "inventory", items: [{ id: "inventory", label: "Inventory", keywords: "stock locations warehouse low stock negative purchase order approval manufacturing" }] },
  { id: "hr", label: "HR", blurb: "Shifts, leave, holidays, punch-in and PF/ESI", module: "hr", items: [{ id: "hr", label: "HR", keywords: "attendance shift leave holiday weekly off selfie punch location workplace payroll pf esi professional tax overtime" }] },
  { id: "accounts", label: "Accounts", blurb: "Books, locking and importing", module: "accounts", items: [{ id: "accounts", label: "Accounts", keywords: "books start lock locking period opening balance deposit bank import tally zoho busy quickbooks migrate" }] },
  { id: "marketing", label: "Marketing", blurb: "Ads, lead forms and tracking", items: [
    { id: "meta", label: "Meta", keywords: "facebook instagram pixel conversions api capi instant forms lead ads mapping sync" },
    { id: "google", label: "Google", keywords: "google ads conversions gclid analytics ga4 measurement search console seo merchant center shopping business profile reviews" },
    { id: "tracking", label: "Website & tracking", module: "crm", keywords: "website form wordpress plugin utm marketing hub key" },
  ] },
  { id: "automations", label: "Automations", blurb: "Rules that work across your apps", items: [{ id: "automations", label: "Automations", keywords: "rules triggers workflow" }] },
  { id: "security", label: "Security & integrations", blurb: "Sign-in and outside services", items: [
    { id: "signin", label: "Google sign-in", keywords: "oauth login sso" },
    { id: "linkedin", label: "LinkedIn", keywords: "linkedin connect company page" },
    { id: "gst", label: "GST lookup", keywords: "gstin api" },
    { id: "ai", label: "AI", keywords: "ai api key gemini claude openai model business knowledge teach learn" },
  ] },
  { id: "data", label: "Data", blurb: "Backups, import/export and logs", items: [{ id: "data", label: "Data & logs", keywords: "backup restore import export csv audit log demo templates" }] },
];

/** Long pages split into sub-tabs (#whatsapp/flow). The first is the default. */
const SUBTABS: Partial<Record<TabId, { id: string; label: string }[]>> = {
  general: [{ id: "branding", label: "Branding" }, { id: "documents", label: "Invoice details" }],
  whatsapp: [{ id: "connection", label: "Connection" }, { id: "replies", label: "Auto-replies" }, { id: "flow", label: "Question flow" }, { id: "hours", label: "Office hours" }, { id: "templates", label: "Templates" }, { id: "history", label: "History" }],
  meta: [{ id: "ads", label: "Pixel & lead ads" }, { id: "forms", label: "Lead form mapping" }],
  notifications: [{ id: "email", label: "Email" }, { id: "push", label: "Push & sound" }],
  accounts: [{ id: "books", label: "Books & locking" }, { id: "import", label: "Import from other software" }],
  data: [{ id: "backups", label: "Backups" }, { id: "import", label: "Import & export" }, { id: "replies", label: "Saved replies" }, { id: "audit", label: "Activity log" }, { id: "demo", label: "Sample data" }],
};
/** The sub-tab each key/value form section sits on */
const SECTION_SUB: Record<string, string> = { brand: "branding", whatsapp: "connection", meta: "ads", meta_leads: "ads", email: "email", push: "push" };

/** Old tab names (bookmarks, links in emails and guides) → where that now lives */
const ALIAS: Record<string, TabId> = { account: "overview", connections: "overview", metaforms: "meta", branches: "pack:branches", repair: "pack:repair", brand: "general" };

const TAB_OF: Record<string, TabId> = { brand: "general", whatsapp: "whatsapp", meta: "meta", meta_leads: "meta", google: "google", ga4: "google", login_google: "signin", email: "notifications", push: "notifications" };

interface SectionDef {
  id: string;
  title: string;
  description: string;
  fields: FieldDef[];
}

const SECTIONS: SectionDef[] = [
  {
    id: "brand",
    title: "Branding",
    description: "Customize the name, color, and logo shown throughout the CRM.",
    fields: [
      { key: "brand.name", label: "Business name", placeholder: "DBS Easy Business Suite" },
      { key: "brand.color", label: "Brand color", type: "color", placeholder: "#2563eb" },
      { key: "brand.logoUrl", label: "Logo URL (or upload above)", type: "url", placeholder: "https://yourdomain.com/logo.png", hint: "Optional — leave blank to use initials" },
      { key: "brand.supportEmail", label: "Support email", type: "email", placeholder: "support@yourdomain.com" },
    ],
  },
  {
    id: "whatsapp",
    title: "WhatsApp",
    description: "Connect the WhatsApp Cloud API to send and receive messages.",
    fields: [
      { key: "wa.phoneNumberId", label: "Phone Number ID", placeholder: "1234567890", hint: "Meta Developer → WhatsApp → API Setup" },
      { key: "wa.accessToken", label: "Access Token", sensitive: true, hint: "Permanent token from a Meta System User" },
      { key: "wa.wabaId", label: "WhatsApp Business Account ID", placeholder: "1029384756", hint: "Optional. Meta Business Settings → WhatsApp accounts. Lets you create and list message templates here" },
      { key: "wa.verifyToken", label: "Verify Token", sensitive: true, hint: "Any random string — used to verify the webhook URL" },
      { key: "wa.appSecret", label: "App Secret", sensitive: true, hint: "Required. Meta Developer → App settings → Basic. Messages are ignored until this is saved, so fake webhook calls can't get in" },
    ],
  },
  {
    id: "meta_leads",
    title: "Meta Instant Forms (Lead Ads)",
    description: "New Facebook / Instagram lead-form submissions arrive in the pipeline within seconds, with campaign, ad set and ad attached.",
    fields: [
      { key: "meta.appSecret", label: "App Secret", sensitive: true, hint: "Required. Meta Developer → App settings → Basic. Webhook calls are ignored until this is saved" },
      { key: "meta.leadVerifyToken", label: "Verify Token", sensitive: true, hint: "Any random string. Paste the same value into Meta when you add the webhook" },
      { key: "meta.pageId", label: "Facebook Page ID (for catching missed leads)", hint: "Optional. Page → About → Page transparency → Page ID. Lets the CRM re-check Meta every 6 hours for any lead the webhook missed" },
      { key: "meta.leadsToken", label: "Leads Access Token (optional)", sensitive: true, hint: "Page or System User token with leads_retrieval + pages_show_list. Leave empty to reuse the Conversions API token below" },
    ],
  },
  {
    id: "meta",
    title: "Meta Conversions API",
    description: "Sends Lead, Qualified and Converted events server-side to your Pixel, so Meta can optimise for leads that actually close.",
    fields: [
      { key: "meta.pixelId", label: "Pixel ID", placeholder: "1234567890", hint: "Meta Business → Events Manager → your Pixel → Settings" },
      { key: "meta.accessToken", label: "Access Token", sensitive: true, hint: "System User token with ads_management + business_management" },
      { key: "meta.testEventCode", label: "Test Event Code", placeholder: "TEST12345", hint: "Optional — shows events in Test Events tab. Remove it when you go live" },
      { key: "meta.qualifiedEvent", label: "Qualified event name", placeholder: "QualifiedLead", hint: "Sent when a lead reaches Qualified, Proposal or Won" },
      { key: "meta.convertedEvent", label: "Converted event name", placeholder: "Purchase", hint: "Sent when a lead reaches Won, with the deal value. Purchase lets you optimise for value / ROAS" },
    ],
  },
  {
    id: "google",
    title: "Google Ads Conversions",
    description: "Uploads Lead, Qualified and Converted as offline conversions. Matches by gclid, or by hashed email/phone (enhanced conversions for leads).",
    fields: [
      { key: "google.developerToken", label: "Developer Token (optional)", sensitive: true, hint: "Not needed any more — uploads use Google's Data Manager API. Only for the old upload route" },
      { key: "google.customerId", label: "Customer ID", placeholder: "1234567890", hint: "Digits only, no dashes" },
      { key: "google.loginCustomerId", label: "Manager (MCC) Customer ID", placeholder: "Only if the account above is under a manager account", hint: "Digits only. Fixes \"User doesn't have permission to access customer\" when your Google login has access through a manager account" },
      { key: "google.conversionAction", label: "Lead — Conversion Action ID", placeholder: "1234567890", hint: "Goals → Conversions → open the action → the ctId number in the URL. Leave blank to skip" },
      { key: "google.qualifiedConversionAction", label: "Qualified — Conversion Action ID", placeholder: "1234567891", hint: "Create an \"Import → CRM / clicks\" conversion action for qualified leads" },
      { key: "google.convertedConversionAction", label: "Converted — Conversion Action ID", placeholder: "1234567892", hint: "Sends the deal value. Set this one as the Primary goal for bidding" },
      { key: "google.currency", label: "Currency code", placeholder: "INR", hint: "Used for deal values sent to both Google and Meta" },
      { key: "google.clientId", label: "OAuth Client ID", hint: "Google Cloud → APIs & Services → Credentials" },
      { key: "google.clientSecret", label: "OAuth Client Secret", sensitive: true },
      { key: "google.refreshToken", label: "OAuth Refresh Token", sensitive: true, hint: "Generate at developers.google.com/oauthplayground with the scope https://www.googleapis.com/auth/datamanager" },
    ],
  },
  {
    id: "ga4",
    title: "Google Analytics 4",
    description: "Sends generate_lead, qualify_lead and close_convert_lead (with the deal value) to GA4. Works for leads from your website with the CRM tracking script or WordPress plugin; leads added by hand or from WhatsApp and Meta forms are skipped. No names, phones or emails are sent.",
    fields: [
      { key: "ga4.measurementId", label: "Measurement ID", placeholder: "G-XXXXXXXXXX", hint: "GA4 → Admin → Data streams → your website. Use the same stream as your website's Google tag. Clear this to stop sending" },
      { key: "ga4.apiSecret", label: "API secret", sensitive: true, hint: "On the same data stream page → Measurement Protocol API secrets → Create" },
      { key: "ga4.leadEvent", label: "New lead event name", placeholder: "generate_lead", hint: "Type off if your website already sends its own lead event to GA4, so leads aren't counted twice" },
    ],
  },
  {
    id: "login_google",
    title: "Google sign-in",
    description: "Adds a “Continue with Google” button to the login page. Only people already in your team can use it: their Google email must match the email on their account. Two-step sign-in still asks for the code.",
    fields: [
      { key: "login.googleClientId", label: "OAuth Client ID", placeholder: "1234567890-abc.apps.googleusercontent.com", hint: "Google Cloud → APIs & Services → Credentials → OAuth client ID (Web application)" },
      { key: "login.googleClientSecret", label: "OAuth Client Secret", sensitive: true, hint: "To hide the Google button again, clear the Client ID and save" },
    ],
  },
  {
    id: "email",
    title: "Email (SMTP)",
    description: "Lets the CRM email your team about new leads and WhatsApp messages. Each person turns alerts on under Account. Gmail: smtp.gmail.com, port 587, and an App Password.",
    fields: [
      { key: "smtp.host", label: "SMTP host", placeholder: "smtp.gmail.com" },
      { key: "smtp.port", label: "Port", placeholder: "587", hint: "587 for most providers, 465 for SSL" },
      { key: "smtp.user", label: "Username", placeholder: "you@yourdomain.com" },
      { key: "smtp.pass", label: "Password", sensitive: true, hint: "For Gmail use an App Password, not your normal password" },
      { key: "smtp.from", label: "From address", placeholder: "CRM <you@yourdomain.com>", hint: "Leave blank to use the username" },
    ],
  },
  {
    id: "push",
    title: "Web Push / PWA",
    description: "Get browser push notifications when a new lead comes in.",
    fields: [
      { key: "vapid.publicKey", label: "VAPID Public Key", hint: "Created automatically for this install. Leave as is: changing it stops notifications on devices that already enabled them" },
      { key: "vapid.privateKey", label: "VAPID Private Key", sensitive: true },
      { key: "vapid.email", label: "VAPID contact email", type: "email", placeholder: "mailto:admin@example.com", hint: "Filled in from your admin email" },
    ],
  },
];

// ── Component ─────────────────────────────────────────────────────────────────

export function SettingsView() {
  // Industry packs add their own items to the group they belong to
  const packs = usePacks();
  const { features, modules } = usePublicConfig();
  // LinkedIn shows once the DBS connect service offers it, or while an account is connected
  const [connect] = useConnectStatus();
  const on = (m?: string) => !m || modules.includes(m);
  const packItems = packs.flatMap((p) => (p.settings?.items ?? []).map((i) => ({ ...i, id: `pack:${i.id}` as TabId, hub: i.hub ?? `pack-${p.id}`, group: p.settings! })));
  const GROUPS: Group[] = [
    ...HUB.filter((g) => on(g.module)).map((g) => ({ ...g, items: [...g.items.filter((i) => on(i.module) && (i.id !== "linkedin" || linkedInTabOn(connect))), ...packItems.filter((i) => i.hub === g.id).map(({ id, label }) => ({ id, label }))] })),
    // A pack item that names no group gets its own
    ...packs.filter((p) => packItems.some((i) => i.hub === `pack-${p.id}` && i.group === p.settings)).map((p) => ({ id: `pack-${p.id}`, label: p.settings!.group, blurb: p.settings!.blurb, items: packItems.filter((i) => i.hub === `pack-${p.id}`).map(({ id, label }) => ({ id, label })) })),
  ];
  const TABS = GROUPS.flatMap((g) => g.items);
  const groupOf = (t: TabId) => GROUPS.find((g) => g.items.some((i) => i.id === t)) ?? GROUPS[0];
  const [q, setQ] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  // As last saved, to tell which forms have unsaved changes
  const [savedValues, setSavedValues] = useState<Record<string, string>>({});
  const dirty = (fields: FieldDef[]) => fields.some((f) => (values[f.key] ?? "") !== (savedValues[f.key] ?? ""));
  const [saving, setSaving] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabId>("overview");
  const [subPick, setSub] = useState("");
  // Phones show either the menu or one page (desktop shows both side by side)
  const [mview, setMview] = useState<"menu" | "page">("menu");

  // Open the tab named in the link (#whatsapp), also when the hash changes on an already-open page.
  // Runs again once the apps and packs are known, so a link to a pack's tab (#pack:branches) lands there.
  const tabKey = TABS.map((t) => t.id).join(",");
  const [wantSearch, setWantSearch] = useState(false); // opened with Ctrl+, : focus the search box once loaded
  useEffect(() => {
    const fromHash = () => {
      const raw = decodeURIComponent(window.location.hash.slice(1));
      if (raw === "search") { setWantSearch(true); searchRef.current?.focus(); return; }
      // Back to /settings with no tab: the list on phones, Overview on desktop
      if (!raw) { setMview("menu"); setTab("overview"); setSub(""); return; }
      const [t, sb = ""] = raw.split("/");
      const h = (ALIAS[t] ?? t) as TabId;
      if (TABS.some((x) => x.id === h)) { setTab(h); setSub(sb); setMview("page"); }
    };
    fromHash();
    // The browser's or phone's Back button walks back through the sections opened here
    window.addEventListener("popstate", fromHash);
    window.addEventListener("hashchange", fromHash);
    return () => { window.removeEventListener("popstate", fromHash); window.removeEventListener("hashchange", fromHash); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabKey]);
  function pickTab(t: TabId, sb = "") {
    if (t !== tab) document.querySelector(".page")?.scrollTo({ top: 0 });
    // Opening a section is a step Back can return from; switching its sub-tabs is not
    const url = `#${t}${sb ? `/${sb}` : ""}`;
    if (t !== tab || mview === "menu") { history.pushState({ settingsStep: true }, "", url); openedHere.current = true; }
    else history.replaceState(history.state, "", url);
    setTab(t); setSub(sb); setQ(""); setMview("page");
  }
  // "‹ Settings": the same as Back when we opened this page from the list, so the two never disagree
  const openedHere = useRef(false);
  function backToMenu() {
    if (openedHere.current && window.location.hash) { history.back(); return; }
    // Arrived straight on this page (a link from elsewhere): the list takes its place, so Back still leaves Settings
    setMview("menu"); setQ("");
    history.replaceState(null, "", window.location.pathname);
    document.querySelector(".page")?.scrollTo({ top: 0 });
  }
  // "/" (or Ctrl/⌘+, which also opens Settings from anywhere: see the sidebar) focuses the search box.
  // Ctrl+K is left alone: it belongs to the accounting shortcuts.
  const searchRef = useRef<HTMLInputElement>(null);
  // Opened with Ctrl+, from another page: focus the box once it has rendered
  useEffect(() => { if (!loading && wantSearch && searchRef.current) { setWantSearch(false); searchRef.current.focus(); } }, [loading, wantSearch]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if ((e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && e.key === ",")) { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Search: by name, group or everyday words ("logo", "STOP", "PIN")
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (g: Group, i: Item) => words.every((w) => `${i.label} ${g.label} ${i.keywords ?? ""}`.toLowerCase().includes(w));
  const status: Partial<Record<string, boolean>> = loading ? {} : connectionStatus(values, connect);
  const subs = (SUBTABS[tab] ?? []).filter((x) => !(tab === "general" && x.id === "documents" && !modules.includes("invoice")) && !(tab === "meta" && x.id === "forms" && !modules.includes("crm")));
  const sub = subs.some((x) => x.id === subPick) ? subPick : subs[0]?.id ?? "";
  const NAV = words.length ? GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => hit(g, i)) })).filter((g) => g.items.length) : GROUPS;

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/settings");
      const data = await res.json();
      setValues(data); setSavedValues(data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function handleChange(key: string, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function saveSection(sectionId: string, fields: FieldDef[]) {
    setSaving(sectionId);
    const payload: Record<string, string> = {};
    for (const f of fields) {
      if (values[f.key] !== undefined) payload[f.key] = values[f.key];
    }
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setSaveError(err.error || "Save failed");
        setTimeout(() => setSaveError(null), 4000);
      } else {
        if (sectionId === "brand" || sectionId === "push" || sectionId === "whatsapp") refreshPublicConfig();
        setSaved(sectionId);
        setTimeout(() => setSaved(null), 2500);
        await load();
      }
    } finally {
      setSaving(null);
    }
  }

  const group = groupOf(tab);
  const content = loading ? (
    <FormSkeleton blocks={3} />
  ) : (
    <div className="page flex-1 overflow-y-auto">
     <div className="max-w-5xl mx-auto w-full p-4 md:p-8">
      <div className={mview === "page" ? "hidden md:block" : ""}>
      <h1 className="text-2xl font-bold mb-1">Settings</h1>
      <p className="text-muted-foreground text-sm mb-6">Everything for your company and apps in one place. Values saved here override environment variables.</p>
      </div>

      <div className="md:grid md:grid-cols-[220px_minmax(0,1fr)] md:gap-8">
      <nav aria-label="Settings" className={`${mview === "page" ? "hidden md:block" : ""} md:sticky md:top-0 md:self-start mb-5 md:mb-0 md:max-h-[calc(100dvh-4rem)] md:overflow-y-auto md:pb-6`}>
        <label className="relative block mb-3">
          <Search aria-hidden className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input ref={searchRef} type="text" name="settings-search" autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search settings" aria-label="Search settings"
            onKeyDown={(e) => { if (e.key === "Enter" && NAV[0]) pickTab(NAV[0].items[0].id); if (e.key === "Escape") setQ(""); }}
            className="w-full rounded-xl md:rounded-lg border bg-card pl-9 pr-8 py-2.5 md:py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          {!q && <kbd className="hidden md:block absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground border rounded px-1 py-0.5 pointer-events-none" title="Press / to search">/</kbd>}
          {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"><X className="w-3.5 h-3.5" /></button>}
        </label>
        {/* Phones: a full-width list like a phone's own settings; desktop: a compact side menu */}
        <div className="space-y-5 md:space-y-4">
          {NAV.map((g) => (
            <div key={g.id}>
              {(g.items.length > 1 || g.items[0].label !== g.label) && <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-3 md:px-3 mb-1.5 md:mb-1">{g.label}</div>}
              <div className="rounded-xl border max-md:bg-card max-md:shadow-sm divide-y overflow-hidden md:rounded-none md:border-0 md:divide-y-0 md:overflow-visible">
              {g.items.map((t) => (
                <button key={t.id} onClick={() => pickTab(t.id)} aria-current={tab === t.id ? "page" : undefined}
                  className={`w-full text-left px-4 py-3.5 md:px-3 md:py-1.5 md:rounded-lg text-[15px] md:text-sm transition-colors text-foreground active:bg-muted ${tab === t.id ? "md:bg-foreground md:text-background md:font-medium" : "md:text-muted-foreground md:hover:text-foreground md:hover:bg-muted"}`}>
                  <span className="flex items-center gap-2"><span className="flex-1">{t.label}</span>{status[t.id] !== undefined && <span title={status[t.id] ? "Connected" : "Not set up"} className={`w-2 h-2 rounded-full shrink-0 ${status[t.id] ? "bg-green-500" : "bg-amber-400"}`} />}<ChevronRight aria-hidden className="w-4 h-4 text-muted-foreground md:hidden" /></span>
                </button>
              ))}
              </div>
            </div>
          ))}
          {words.length > 0 && NAV.length === 0 && <p className="px-3 text-sm text-muted-foreground">Nothing matches &ldquo;{q}&rdquo;.</p>}
        </div>
      </nav>
      <div className={`min-w-0 ${mview === "menu" ? "hidden md:block" : ""}`}>
      <button type="button" onClick={backToMenu} className="md:hidden -ml-1.5 mb-3 inline-flex items-center gap-0.5 text-sm font-medium text-indigo-600 py-1"><ChevronLeft className="w-5 h-5" /> Settings</button>
      <div className="mb-5">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-2xl md:text-lg font-bold md:font-semibold">{TABS.find((t) => t.id === tab)?.label}</h2>
          {status[tab] !== undefined && <span className={`text-xs font-medium rounded-full px-2 py-0.5 ${status[tab] ? "bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300" : "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"}`}>{status[tab] ? "Connected" : "Not set up"}</span>}
        </div>
        <p className="text-sm text-muted-foreground">{group.blurb}</p>
        {subs.length > 1 && (
          <div role="tablist" aria-label={`${TABS.find((t) => t.id === tab)?.label} sections`} className="mt-4 flex gap-1 overflow-x-auto border-b -mx-1 px-1">
            {subs.map((x) => (
              <button key={x.id} role="tab" aria-selected={sub === x.id} onClick={() => pickTab(tab, x.id)}
                className={`px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px ${sub === x.id ? "border-indigo-600 text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{x.label}</button>
            ))}
          </div>
        )}
      </div>

      <div key={`${tab}/${sub}`} className="space-y-8 fade-in-fast">
        {tab === "assignment" && <><SetupGuide id="assignment" /><LeadAssignment />{features?.branches && modules.includes("repair") && <BranchesCard part="crm" />}</>}
        {tab === "overview" && <><SetupChecklist values={values} onGo={(t) => pickTab(t as TabId)} /><AccountPane /></>}
        {tab === "team" && <div className="settings-embed"><TeamList /></div>}
        {tab === "projects" && <div className="settings-embed"><ProjectsSettings /></div>}
        {tab === "inventory" && <div className="settings-embed"><InventorySettings /></div>}
        {tab === "hr" && <div className="settings-embed"><HrSettings /></div>}
        {tab === "accounts" && <div className="settings-embed">{sub === "import" ? <ImportBooks /> : <AccountsBooks />}</div>}
        {tab === "mobilemenu" && <MobileMenuCard />}
        {tab === "social" && <SocialInboxCard />}
        <ConnectCards tab={tab} sub={sub} />
        {packItems.filter((i) => i.id === tab).map((i) => <i.Component key={i.id} />)}
        {SECTIONS.filter((s) => TAB_OF[s.id] === tab && (!SECTION_SUB[s.id] || SECTION_SUB[s.id] === sub)).map((section) => (
          <div key={section.id} className="rounded-xl border bg-card p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold">{section.title}</h2>
              <p className="text-sm text-muted-foreground mt-0.5">{section.description}</p>
            </div>

            {section.id === "brand" && (
              <LogoUpload
                url={values["brand.logoUrl"] ?? ""}
                onChange={(url) => { handleChange("brand.logoUrl", url); setSavedValues((v) => ({ ...v, "brand.logoUrl": url })); refreshPublicConfig(); }}
              />
            )}

            <SetupGuide id={section.id} />

            <div className="space-y-4">
              {section.fields.map((field) => (
                <Field
                  key={field.key}
                  def={field}
                  value={values[field.key] ?? ""}
                  onChange={(v) => handleChange(field.key, v)}
                />
              ))}
            </div>

            <div className={`save-bar flex items-center gap-3 pt-1 ${dirty(section.fields) ? "is-dirty" : ""}`}>
              <button
                onClick={() => saveSection(section.id, section.fields)}
                disabled={saving === section.id || !dirty(section.fields)}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors disabled:opacity-60"
              >
                {saving === section.id ? "Saving…" : "Save"}
              </button>
              {dirty(section.fields) && saving !== section.id && <span className="text-sm text-amber-600 dark:text-amber-400">Unsaved changes</span>}
              {saved === section.id && (
                <span className="text-sm text-green-600 dark:text-green-400">✓ Saved</span>
              )}
              {saveError && saving === null && (
                <span className="text-sm text-red-500">{saveError}</span>
              )}
            </div>
          </div>
        ))}
        {tab === "general" && sub === "documents" && <InvoiceSettings part="business" />}
        {tab === "fields" && <><CustomFieldsManager /><FieldRules /></>}
        {tab === "goals" && <GoalsCard />}
        {tab === "invoice" && <InvoiceSettings part="numbering" />}
        {tab === "meta" && sub === "forms" && <><MetaMappingCard /><MetaSyncCard /></>}
        {tab === "automations" && <RulesPage app="core" embedded />}
        {tab === "gst" && <GstLookupCard />}
        {tab === "ai" && <><AiKeyCard /><AiAutoCard /><AiKnowledgeCard /></>}
        {tab === "whatsapp" && sub === "connection" && <><WhatsAppConnectCard /><WhatsAppProfileCard /></>}
        {tab === "whatsapp" && sub === "replies" && <WhatsAppAutoRepliesCard />}
        {tab === "whatsapp" && sub === "flow" && <WhatsAppFlowCard />}
        {tab === "whatsapp" && sub === "hours" && <WhatsAppOfficeHoursCard />}
        {tab === "whatsapp" && sub === "templates" && <WhatsAppTemplatesCard />}
        {tab === "whatsapp" && sub === "history" && <WhatsAppHistoryCard />}
        {tab === "data" && sub === "backups" && <BackupCard />}
        {tab === "data" && sub === "import" && <ImportExportCard />}
        {tab === "data" && sub === "replies" && <TemplatesCard />}
        {tab === "data" && sub === "audit" && <AuditCard />}
        {tab === "data" && sub === "demo" && <DemoCard />}
        {tab === "notifications" && sub === "email" && <EmailLogCard />}
        {tab === "notifications" && sub === "push" && <SoundCard />}
        {tab === "tracking" && (<><WebsiteTracking /><MarketingHubKey /><ConversionTools /></>)}
      </div>
      </div>
      </div>
     </div>
    </div>
  );

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      {content}
    </div>
  );
}

// ── Account / workspace ───────────────────────────────────────────────────────

function AccountPane() {
  const link = "flex items-center justify-between rounded-xl border bg-card px-4 py-3 hover:bg-muted/50";
  return (
    <>
      <UpdateCard />
      <LicenceCard />
      <ModulesCard />
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/account" className={link}>
          <div><div className="text-sm font-medium">Your account</div><div className="text-xs text-muted-foreground">Password, two-step sign-in, this device&apos;s notifications</div></div>
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
        </Link>
        <Link href="/settings#team" className={link}>
          <div><div className="text-sm font-medium">Team</div><div className="text-xs text-muted-foreground">Add people and choose what they can see</div></div>
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
        </Link>
      </div>
    </>
  );
}

// ── Logo upload ───────────────────────────────────────────────────────────────

function LogoUpload({ url, onChange }: { url: string; onChange: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true); setErr("");
    const r = await fetch("/api/brand/logo", { method: "POST", headers: { "Content-Type": file.type }, body: file }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (r?.ok) onChange(d.url); else setErr(d.error || "Upload failed");
  }
  async function remove() {
    setBusy(true); setErr("");
    const r = await fetch("/api/brand/logo", { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (r?.ok) onChange(""); else setErr("Could not remove the logo");
  }
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium">Logo</label>
      <div className="flex items-center gap-3">
        <div className="w-14 h-14 rounded-xl border bg-muted/40 flex items-center justify-center overflow-hidden shrink-0">
          {url ? <img src={url} alt="Current logo" className="w-full h-full object-contain" /> : <span className="text-xs text-muted-foreground">None</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <label className={`px-3 py-2 rounded-lg border text-sm cursor-pointer hover:bg-muted ${busy ? "opacity-60 pointer-events-none" : ""}`}>
            {busy ? "Uploading…" : url ? "Replace logo" : "Upload logo"}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.ico" className="sr-only" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {url && <button type="button" onClick={remove} disabled={busy} className="px-3 py-2 rounded-lg text-sm text-red-600 hover:bg-muted">Remove</button>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Square PNG, 512×512 or larger, works best. Also used as the browser tab icon. Max 1 MB. Uploads save immediately.</p>
      {err && <p role="alert" className="text-xs text-red-500">{err}</p>}
    </div>
  );
}

// ── Field ─────────────────────────────────────────────────────────────────────

// Secret keys are not login passwords: stop browsers/password managers filling the saved login (and the email into the field before it).
const noAutofill = { autoComplete: "new-password", "data-1p-ignore": true, "data-lpignore": "true", "data-bwignore": true, "data-form-type": "other" } as const;

function Field({
  def,
  value,
  onChange,
}: {
  def: FieldDef;
  value: string;
  onChange: (v: string) => void;
}) {
  const [show, setShow] = useState(false);
  const isMasked = def.sensitive && value === "••••••••";
  const inputType = def.sensitive ? (show ? "text" : "password") : (def.type ?? "text");

  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium">{def.label}</label>
      <div className="relative">
        {def.type === "color" ? (
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={value || "#2563eb"}
              onChange={(e) => onChange(e.target.value)}
              className="w-10 h-10 rounded-lg border cursor-pointer p-0.5"
            />
            <input
              type="text"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={def.placeholder}
              className="flex-1 px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        ) : (
          <input
            type={inputType}
            {...(def.sensitive ? noAutofill : {})}
            value={isMasked ? "" : value}
            placeholder={isMasked ? "••••••••  (saved)" : def.placeholder}
            onChange={(e) => onChange(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 pr-16"
          />
        )}
        {def.sensitive && value && (
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground px-2 py-1"
          >
            {show ? "Hide" : "Show"}
          </button>
        )}
      </div>
      {def.hint && <p className="text-xs text-muted-foreground">{def.hint}</p>}
    </div>
  );
}
