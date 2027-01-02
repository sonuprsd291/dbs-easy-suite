"use client";

import { FormSkeleton } from "@/components/ui/skeletons";
import { useEffect, useId, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Search, UserRound, X } from "lucide-react";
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
import { ALIAS, HUB, PACK_INFO, PACK_ICON_FALLBACK, SUBTABS, searchSettings, type Group, type Item, type TabId } from "./settings-nav";
import { ConnectCards, WhatsAppConnectCard, linkedInTabOn, useConnectStatus } from "./easy-connect";

// ── Types ─────────────────────────────────────────────────────────────────────

interface FieldDef {
  key: string;
  label: string;
  placeholder?: string;
  sensitive?: boolean;
  type?: "text" | "color" | "email" | "url";
  hint?: string;
  /** Rarely needed: tucked under "Advanced options" */
  advanced?: boolean;
}

/** The sub-tab each key/value form section sits on */
const SECTION_SUB: Record<string, string> = { brand: "branding", whatsapp: "connection", meta: "ads", meta_leads: "ads", email: "email", push: "push" };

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
    description: "The name, colour and logo your team and customers see.",
    fields: [
      { key: "brand.name", label: "Business name", placeholder: "DBS Easy Business Suite" },
      { key: "brand.color", label: "Brand color", type: "color", placeholder: "#2563eb" },
      { key: "brand.logoUrl", advanced: true, label: "Logo URL (or upload above)", type: "url", placeholder: "https://yourdomain.com/logo.png", hint: "Optional — leave blank to use initials" },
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
      { key: "meta.testEventCode", advanced: true, label: "Test Event Code", placeholder: "TEST12345", hint: "Optional — shows events in Test Events tab. Remove it when you go live" },
      { key: "meta.qualifiedEvent", advanced: true, label: "Qualified event name", placeholder: "QualifiedLead", hint: "Sent when a lead reaches Qualified, Proposal or Won" },
      { key: "meta.convertedEvent", advanced: true, label: "Converted event name", placeholder: "Purchase", hint: "Sent when a lead reaches Won, with the deal value. Purchase lets you optimise for value / ROAS" },
    ],
  },
  {
    id: "google",
    title: "Google Ads Conversions",
    description: "Uploads Lead, Qualified and Converted as offline conversions. Matches by gclid, or by hashed email/phone (enhanced conversions for leads).",
    fields: [
      { key: "google.developerToken", advanced: true, label: "Developer Token (optional)", sensitive: true, hint: "Not needed any more — uploads use Google's Data Manager API. Only for the old upload route" },
      { key: "google.customerId", label: "Customer ID", placeholder: "1234567890", hint: "Digits only, no dashes" },
      { key: "google.loginCustomerId", advanced: true, label: "Manager (MCC) Customer ID", placeholder: "Only if the account above is under a manager account", hint: "Digits only. Fixes \"User doesn't have permission to access customer\" when your Google login has access through a manager account" },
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
      { key: "vapid.publicKey", advanced: true, label: "VAPID Public Key", hint: "Created automatically for this install. Leave as is: changing it stops notifications on devices that already enabled them" },
      { key: "vapid.privateKey", advanced: true, label: "VAPID Private Key", sensitive: true },
      { key: "vapid.email", advanced: true, label: "VAPID contact email", type: "email", placeholder: "mailto:admin@example.com", hint: "Filled in from your admin email" },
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
  const packNav = (hub: string): Item[] => packItems.filter((i) => i.hub === hub).map(({ id, label, group }) => ({ id, label, blurb: PACK_INFO[id]?.blurb ?? group.blurb, icon: PACK_INFO[id]?.icon ?? PACK_ICON_FALLBACK }));
  const GROUPS: Group[] = [
    ...HUB.map((g) => ({ ...g, items: [...g.items.filter((i) => on(i.module) && (i.id !== "linkedin" || linkedInTabOn(connect))), ...packNav(g.id)] })),
    // A pack item that names no group gets its own
    ...packs.filter((p) => p.settings).map((p) => ({ id: `pack-${p.id}`, label: p.settings!.group, tone: "slate" as const, items: packNav(`pack-${p.id}`) })),
  ].filter((g) => g.items.length);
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
      const [t, sb = ""] = (ALIAS[raw] ?? raw).split("/");
      const h = t as TabId;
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
  const status: Partial<Record<string, boolean>> = loading ? {} : connectionStatus(values, connect);
  const subsOf = (t: TabId) => (SUBTABS[t] ?? []).filter((x) => !(t === "general" && x.id === "documents" && !modules.includes("invoice")) && !(t === "meta" && x.id === "forms" && !modules.includes("crm")));
  const subs = subsOf(tab);
  const sub = subs.some((x) => x.id === subPick) ? subPick : subs[0]?.id ?? "";
  const searching = !!q.trim();
  const hits = searchSettings(GROUPS, subsOf, q);
  // Keep the open page's row in view in the side menu (it scrolls by itself when every app is on)
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current, row = nav?.querySelector<HTMLElement>("[aria-current=page]");
    if (!nav || !row || nav.scrollHeight <= nav.clientHeight) return;
    const n = nav.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (r.top < n.top + 64) nav.scrollTop -= n.top + 64 - r.top; else if (r.bottom > n.bottom) nav.scrollTop += r.bottom - n.bottom + 16;
  }, [tab, loading, searching]);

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

  function discard(fields: FieldDef[]) {
    setValues((prev) => ({ ...prev, ...Object.fromEntries(fields.map((f) => [f.key, savedValues[f.key] ?? ""])) }));
  }

  const group = groupOf(tab);
  const item = group.items.find((i) => i.id === tab) ?? group.items[0];
  const content = loading ? (
    <FormSkeleton blocks={3} />
  ) : (
    <div className="page flex-1 overflow-y-auto">
     <div className="settings-hub max-w-6xl mx-auto w-full p-4 md:px-8 md:pt-8 md:pb-16">
      <div className={`${mview === "page" ? "hidden md:block" : ""} mb-5 md:mb-7`}>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-muted-foreground text-sm mt-1">Your company, team, channels and apps in one place.</p>
      </div>

      <div className="md:grid md:grid-cols-[232px_minmax(0,1fr)] md:gap-10">
      <nav ref={navRef} aria-label="Settings" className={`${mview === "page" ? "hidden md:block" : ""} no-scrollbar md:sticky md:top-0 md:self-start md:-mx-2 md:px-2 md:max-h-[calc(100dvh-1rem)] md:overflow-y-auto md:pb-6`}>
        <div className="settings-search md:sticky md:top-0 md:z-10 md:-mt-2 md:-mx-2 md:px-2 md:pt-2 mb-4 md:mb-2 md:pb-2">
        <label className="relative block">
          <Search aria-hidden className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input ref={searchRef} type="text" name="settings-search" autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search settings" aria-label="Search settings"
            onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) pickTab(hits[0].item.id, hits[0].sub?.id); if (e.key === "Escape") setQ(""); }}
            className="w-full rounded-xl md:rounded-lg border bg-card pl-9 pr-8 py-2.5 md:py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          {!q && <kbd className="hidden md:block absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground border rounded px-1 py-0.5 pointer-events-none" title="Press / to search">/</kbd>}
          {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"><X className="w-3.5 h-3.5" /></button>}
        </label>
        </div>
        {searching ? (
          <div className="settings-list">
            {hits.map(({ item: i, group: g, sub: sb }) => (
              <button key={`${i.id}/${sb?.id ?? ""}`} type="button" onClick={() => pickTab(i.id, sb?.id)} className="settings-row">
                <NavIcon item={i} tone={g.tone} />
                <span className="min-w-0 flex-1"><span className="block truncate text-foreground">{sb?.label ?? i.label}</span><span className="block truncate text-xs font-normal text-muted-foreground">{sb ? i.label : g.label}</span></span>
                <ChevronRight aria-hidden className="w-4 h-4 text-muted-foreground md:hidden" />
              </button>
            ))}
            {hits.length === 0 && <p className="px-4 py-4 md:px-2.5 text-sm text-muted-foreground">Nothing matches &ldquo;{q}&rdquo;. Try another word, like &ldquo;logo&rdquo; or &ldquo;backup&rdquo;.</p>}
          </div>
        ) : (
        /* Phones: a full-width list like a phone's own settings; desktop: a compact side menu */
        <div className="space-y-6 md:space-y-5">
          {GROUPS.map((g) => (
            <div key={g.id} role="group" aria-label={g.label}>
              {(g.items.length > 1 || g.items[0].label !== g.label) && <div aria-hidden className="text-[13px] md:text-xs font-semibold text-muted-foreground px-1 md:px-2.5 mb-2 md:mb-1">{g.label}</div>}
              <div className="settings-list">
              {g.items.map((t) => (
                <button key={t.id} type="button" onClick={() => pickTab(t.id)} aria-current={tab === t.id ? "page" : undefined} className="settings-row">
                  <NavIcon item={t} tone={g.tone} />
                  <span className="min-w-0 flex-1 truncate">{t.label}</span>
                  {status[t.id] && <span title="Connected" className="inline-flex shrink-0"><Check aria-hidden className="w-3.5 h-3.5 text-green-600 dark:text-green-400" strokeWidth={2.5} /><span className="sr-only">Connected</span></span>}
                  {status[t.id] === false && <span className="md:hidden text-xs text-muted-foreground">Not set up</span>}
                  <ChevronRight aria-hidden className="w-4 h-4 text-muted-foreground md:hidden" />
                </button>
              ))}
              </div>
            </div>
          ))}
        </div>
        )}
      </nav>
      <div className={`min-w-0 ${mview === "menu" ? "hidden md:block" : ""}`}>
      <button type="button" onClick={backToMenu} className="md:hidden -ml-1.5 mb-3 inline-flex items-center gap-0.5 text-sm font-medium text-indigo-600 dark:text-indigo-400 py-1"><ChevronLeft className="w-5 h-5" /> Settings</button>
      <div className="mb-6">
        <div className="flex items-center gap-3.5">
          <span aria-hidden className={`tile-icon tone-${group.tone} !w-11 !h-11`}><item.icon className="w-5 h-5" /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-x-2.5 gap-y-1 flex-wrap">
              <h2 className="text-xl font-bold leading-tight">{item.label}</h2>
              {status[tab] !== undefined && <span className={`inline-flex items-center gap-1.5 text-xs font-medium rounded-full px-2 py-0.5 ${status[tab] ? "bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300" : "bg-muted text-muted-foreground"}`}><span aria-hidden className={`w-1.5 h-1.5 rounded-full ${status[tab] ? "bg-green-500" : "bg-muted-foreground/50"}`} />{status[tab] ? "Connected" : "Not set up"}</span>}
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">{item.blurb}</p>
          </div>
        </div>
        {subs.length > 1 && (
          <div role="tablist" aria-label={`${item.label} sections`} className="no-scrollbar mt-5 flex gap-1 overflow-x-auto border-b -mx-4 px-4 md:mx-0 md:px-0 !bg-transparent !border-border">
            {subs.map((x) => (
              <button key={x.id} ref={sub === x.id ? showTab : undefined} role="tab" aria-selected={sub === x.id} onClick={() => pickTab(tab, x.id)}
                className={`px-3 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 ${sub === x.id ? "border-indigo-600 text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{x.label}</button>
            ))}
          </div>
        )}
      </div>

      <div key={`${tab}/${sub}`} className="settings-body space-y-5 fade-in-fast">
        {tab === "assignment" && <><SetupGuide id="assignment" /><LeadAssignment />{features?.branches && modules.includes("repair") && <BranchesCard part="crm" />}</>}
        {tab === "overview" && <Overview groups={GROUPS} status={status} onGo={pickTab} checklist={<SetupChecklist values={values} status={status} onGo={(t) => pickTab(t as TabId)} />} />}
        {tab === "plan" && (sub === "licence" ? <LicenceCard /> : sub === "updates" ? <UpdateCard /> : <ModulesCard />)}
        {tab === "team" && <div className="settings-embed"><TeamList /></div>}
        {tab === "projects" && <div className="settings-embed"><ProjectsSettings /></div>}
        {tab === "inventory" && <div className="settings-embed"><InventorySettings /></div>}
        {tab === "hr" && <div className="settings-embed"><HrSettings /></div>}
        {tab === "accounts" && <div className="settings-embed">{sub === "import" ? <ImportBooks /> : <AccountsBooks />}</div>}
        {tab === "mobilemenu" && <MobileMenuCard />}
        {tab === "social" && <SocialInboxCard />}
        <ConnectCards tab={tab} sub={sub} />
        {tab === "whatsapp" && sub === "connection" && <WhatsAppConnectCard />}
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

            <Fields defs={section.fields} values={values} saved={savedValues} onChange={handleChange} />

            <div className={`save-bar flex items-center gap-3 pt-1 ${dirty(section.fields) ? "is-dirty" : "is-clean"}`}>
              <button
                onClick={() => saveSection(section.id, section.fields)}
                disabled={saving === section.id || !dirty(section.fields)}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors disabled:opacity-60"
              >
                {saving === section.id ? "Saving…" : "Save changes"}
              </button>
              {dirty(section.fields) && saving !== section.id && <>
                <button type="button" onClick={() => discard(section.fields)} className="px-3.5 py-2 rounded-lg border text-sm font-medium hover:bg-muted">Discard</button>
                <span className="text-sm text-muted-foreground">Unsaved changes</span>
              </>}
              {saved === section.id && (
                <span role="status" className="inline-flex items-center gap-1.5 text-sm text-green-700 dark:text-green-400"><Check aria-hidden className="w-4 h-4" /> Saved</span>
              )}
              {saveError && saving === null && (
                <span role="alert" className="text-sm text-red-600 dark:text-red-400">{saveError}</span>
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
        {tab === "whatsapp" && sub === "connection" && <WhatsAppProfileCard />}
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

// ── Navigation pieces ─────────────────────────────────────────────────────────

/** Phones: a coloured tile, like a phone's own settings. Desktop: a plain line icon. */
function NavIcon({ item, tone }: { item: Item; tone: Group["tone"] }) {
  return <span aria-hidden className={`settings-icon tone-${tone}`}><item.icon className="w-[18px] h-[18px] md:w-4 md:h-4" /></span>;
}

/** Phones: a link straight to a far sub-tab (#whatsapp/templates) scrolls the strip so it shows */
function showTab(el: HTMLButtonElement | null) {
  const strip = el?.parentElement;
  if (!el || !strip || strip.scrollWidth <= strip.clientWidth) return;
  strip.scrollLeft = el.offsetLeft - strip.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2;
}

/** The landing page: what's left to set up, then every section by name */
function Overview({ groups, status, onGo, checklist }: { groups: Group[]; status: Partial<Record<string, boolean>>; onGo: (t: TabId) => void; checklist: React.ReactNode }) {
  return (
    <>
      {checklist}
      <div className="grid gap-5 lg:grid-cols-2">
        {groups.filter((g) => g.id !== "overview").map((g) => (
          <section key={g.id} aria-label={g.label} className="rounded-xl border bg-card overflow-hidden">
            <h3 className="px-5 pt-4 pb-2 text-sm font-semibold">{g.label}</h3>
            <div className="px-2 pb-2">
              {g.items.map((i) => (
                <button key={i.id} type="button" onClick={() => onGo(i.id)} className="w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-muted">
                  <span aria-hidden className={`tile-icon tone-${g.tone}`}><i.icon className="w-[18px] h-[18px]" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{i.label}</span><span className="block text-xs text-muted-foreground">{i.blurb}</span></span>
                  {status[i.id] && <span className="shrink-0 text-xs font-medium text-green-700 dark:text-green-400">Connected</span>}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <Link href="/account" className="flex items-center gap-3 rounded-xl border bg-card px-5 py-4">
        <span aria-hidden className="tile-icon tone-slate"><UserRound className="w-[18px] h-[18px]" /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium">Your account</span><span className="block text-xs text-muted-foreground">Password, two-step sign-in, this device&apos;s notifications</span></span>
        <ChevronRight aria-hidden className="w-4 h-4 text-muted-foreground shrink-0" />
      </Link>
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

/** A section's fields in two columns, with the rarely needed ones folded away (open if one has an unsaved change) */
function Fields({ defs, values, saved, onChange }: { defs: FieldDef[]; values: Record<string, string>; saved: Record<string, string>; onChange: (key: string, v: string) => void }) {
  const advanced = defs.filter((f) => f.advanced), main = defs.filter((f) => !f.advanced);
  const [open, setOpen] = useState(() => advanced.some((f) => (values[f.key] ?? "") !== (saved[f.key] ?? "")));
  const grid = (list: FieldDef[]) => (
    <div className="grid gap-x-5 gap-y-5 lg:grid-cols-2">
      {list.map((f) => <Field key={f.key} def={f} value={values[f.key] ?? ""} onChange={(v) => onChange(f.key, v)} />)}
    </div>
  );
  return (
    <div className="space-y-5">
      {main.length > 0 && grid(main)}
      {advanced.length > 0 && (
        <div className="space-y-4">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
            <ChevronDown aria-hidden className={`w-4 h-4 transition-transform ${open ? "" : "-rotate-90"}`} /> Advanced options
          </button>
          {open && grid(advanced)}
        </div>
      )}
    </div>
  );
}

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
  const id = useId();
  const isMasked = def.sensitive && value === "••••••••";
  const inputType = def.sensitive ? (show ? "text" : "password") : (def.type ?? "text");

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{def.label}</label>
      <div className="relative">
        {def.type === "color" ? (
          <div className="flex items-center gap-3">
            <input
              type="color"
              aria-label={`${def.label}: pick`}
              value={value || "#2563eb"}
              onChange={(e) => onChange(e.target.value)}
              className="w-10 h-10 rounded-lg border cursor-pointer p-0.5"
            />
            <input
              id={id}
              type="text"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={def.placeholder}
              className="flex-1 px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        ) : (
          <input
            id={id}
            aria-describedby={def.hint ? `${id}-hint` : undefined}
            type={inputType}
            {...(def.sensitive ? noAutofill : {})}
            value={isMasked ? "" : value}
            placeholder={isMasked ? "••••••••  (saved)" : def.placeholder}
            onChange={(e) => onChange(e.target.value)}
            className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 ${def.sensitive ? "pr-16" : ""}`}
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
      {def.hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{def.hint}</p>}
    </div>
  );
}
