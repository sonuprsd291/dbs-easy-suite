"use client";

import { FormSkeleton } from "@/components/ui/skeletons";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { refreshPublicConfig } from "@/components/auth/use-public-config";
import { ConversionTools } from "@/components/settings/conversion-tools";
import { WebsiteTracking } from "@/components/settings/website-tracking";
import { MarketingHubKey } from "@/components/settings/marketing-hub-key";
import { UpdateCard } from "@/components/settings/updates";
import { SetupChecklist, SetupGuide } from "@/components/settings/setup-guide";
import { InvoiceSettings } from "@/components/invoices/invoice-settings";
import { ModulesCard } from "@/components/settings/modules-card";
import { LicenceCard } from "@/components/settings/licence-card";
import { SoundCard } from "@/components/settings/sound-card";
import { ConnectionsCard } from "@/components/settings/connections-card";
import { GstLookupCard } from "./gst-lookup-card";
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
import { FeaturesCard } from "@/components/settings/features-card";
import { MobileMenuCard } from "@/components/settings/mobile-menu-card";
import { WhatsAppFlowCard } from "@/components/settings/wa-flow-card";
import { WhatsAppProfileCard } from "@/components/settings/wa-profile";
import { WhatsAppOfficeHoursCard } from "@/components/settings/wa-office-hours";
import { EmailLogCard } from "@/components/settings/email-log";
import { WhatsAppHistoryCard } from "@/components/settings/wa-history";
import { AuditCard, BackupCard, DemoCard, ImportExportCard, MetaMappingCard, MetaSyncCard, TemplatesCard } from "@/components/settings/data-tools";
import { SocialInboxCard } from "./social-card";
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

type TabId = `pack:${string}` | "features" | "mobilemenu" | "branches" | "team" | "account" | "goals" | "general" | "data" | "assignment" | "meta" | "google" | "whatsapp" | "notifications" | "tracking" | "invoice" | "fields" | "metaforms" | "connections" | "automations" | "gst" | "signin" | "social" | "linkedin";

export type Scope = "core" | "crm" | "invoice";
type Group = { id: string; label: string; blurb: string; items: { id: TabId; label: string }[] };

/** Core holds the company, team and every credential; each app keeps only how it behaves. */
const SCOPES: Record<Scope, { base: string; title: string; intro: string; groups: Group[] }> = {
  core: {
    base: "/settings", title: "Core settings", intro: "Your company, team and the connections every app shares. Values saved here override environment variables.",
    groups: [
      { id: "account", label: "Company", blurb: "Your company, team and install", items: [{ id: "account", label: "Workspace" }, { id: "team", label: "Team" }, { id: "features", label: "Features" }, { id: "mobilemenu", label: "Mobile menu" }, { id: "branches", label: "Branches" }, { id: "general", label: "Branding" }, { id: "automations", label: "Cross-app automations" }] },
      { id: "connections", label: "Connections", blurb: "Accounts and keys used by every app", items: [
        { id: "notifications", label: "Email & push" },
        { id: "whatsapp", label: "WhatsApp" },
        { id: "meta", label: "Meta" },
        { id: "social", label: "Instagram & Facebook" },
        { id: "google", label: "Google Ads" },
        { id: "signin", label: "Google sign-in" },
        { id: "linkedin", label: "LinkedIn" },
        { id: "gst", label: "GST lookup" },
      ] },
      { id: "data", label: "Data", blurb: "Backups, import/export and logs", items: [{ id: "data", label: "Data & logs" }] },
    ],
  },
  crm: {
    base: "/crm/settings", title: "CRM settings", intro: "How the CRM works for your team. Accounts and keys live in Core settings.",
    groups: [
      { id: "crm", label: "CRM", blurb: "Leads, pipeline and follow-ups", items: [
        { id: "fields", label: "Fields & rules" },
        { id: "assignment", label: "Lead assignment" },
        { id: "goals", label: "Goals & rewards" },
        { id: "tracking", label: "Website & tracking" },
        { id: "metaforms", label: "Meta lead forms" },
        { id: "connections", label: "Connections" },
      ] },
    ],
  },
  invoice: {
    base: "/invoicing/settings", title: "Invoicing settings", intro: "Your billing details, numbering and defaults. Accounts and keys live in Core settings.",
    groups: [
      { id: "invoice", label: "Invoicing", blurb: "Quotes, invoices and payments", items: [
        { id: "invoice", label: "Business & numbering" },
        { id: "connections", label: "Connections" },
      ] },
    ],
  },
};

/** Which connections each app relies on (shown on its Connections tab). */
const APP_CONNECTIONS: Record<Scope, ("email" | "whatsapp" | "metaLeads" | "metaCapi" | "google")[]> = {
  core: [], crm: ["email", "whatsapp", "metaLeads", "metaCapi", "google"], invoice: ["email", "whatsapp"],
};

const TAB_OF: Record<string, TabId> = { brand: "general", whatsapp: "whatsapp", meta: "meta", meta_leads: "meta", google: "google", login_google: "signin", email: "notifications", push: "notifications" };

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

export function SettingsView({ scope }: { scope: Scope }) {
  const S = SCOPES[scope];
  // Industry packs add their own section to the settings of the app they plug into
  const packs = usePacks();
  const packItems = packs.filter((p) => p.settings?.scope === scope).map((p) => ({ group: p.settings!, items: p.settings!.items.map((i) => ({ ...i, id: `pack:${i.id}` as TabId })) }));
  // Optional features that are off leave no trace in the settings
  const { features, modules } = usePublicConfig();
  const FEATURE_TABS: Partial<Record<TabId, string>> = { branches: "branches", social: "socialInbox" };
  const [connect] = useConnectStatus();
  const shown = S.groups.map((g) => ({ ...g, items: g.items.filter((i) => (!FEATURE_TABS[i.id] || !features || features[FEATURE_TABS[i.id]!]) && (i.id !== "linkedin" || linkedInTabOn(connect))) }));
  const GROUPS: Group[] = [...shown, ...packItems.map(({ group, items }) => ({ id: `pack-${group.group}`, label: group.group, blurb: group.blurb, items: items.map(({ id, label }) => ({ id, label })) }))];
  const TABS = GROUPS.flatMap((g) => g.items);
  const groupOf = (t: TabId) => GROUPS.find((g) => g.items.some((i) => i.id === t)) ?? GROUPS[0];
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabId>(GROUPS[0].items[0].id);

  // Open the tab named in the link (#whatsapp), also when the hash changes on an already-open page
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1) as TabId;
      if (TABS.some((t) => t.id === h)) setTab(h);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The LinkedIn tab appears once the connect service has answered: open it if the link asked for it
  useEffect(() => { if (window.location.hash === "#linkedin" && linkedInTabOn(connect)) setTab("linkedin"); }, [connect]);
  function pickTab(t: TabId) {
    if (t === "team") { window.location.assign("/settings/team"); return; }
    // A tab that lives in another settings area (e.g. the checklist pointing at CRM): go there
    if (!TABS.some((x) => x.id === t)) {
      const other = (Object.values(SCOPES)).find((s) => s.groups.some((g) => g.items.some((i) => i.id === t)));
      if (other) { window.location.assign(`${other.base}#${t}`); return; }
    }
    setTab(t);
    history.replaceState(null, "", `#${t}`);
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/settings");
      const data = await res.json();
      setValues(data);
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
      <h1 className="text-2xl font-bold mb-1">{S.title}</h1>
      <p className="text-muted-foreground text-sm mb-6">{S.intro}{scope !== "core" && <> <Link href="/settings" className="text-indigo-600 hover:underline">Open Core settings</Link></>}</p>

      {/* Category switcher (phones: segmented row; desktop: left rail below) */}
      <div className="md:hidden mb-4 space-y-3">
        {GROUPS.length > 1 && <div role="tablist" aria-label="Settings category" className="grid gap-1 rounded-xl border p-1 bg-card" style={{ gridTemplateColumns: `repeat(${GROUPS.length}, minmax(0, 1fr))` }}>
          {GROUPS.map((g) => (
            <button key={g.id} role="tab" aria-selected={group.id === g.id} onClick={() => pickTab(g.items[0].id)}
              className={`py-1.5 rounded-lg text-xs font-medium ${group.id === g.id ? "bg-foreground text-background" : "text-muted-foreground"}`}>{g.label}</button>
          ))}
        </div>}
        {group.items.length > 1 && (
          <div className="flex gap-1 overflow-x-auto -mx-1 px-1 pb-1">
            {group.items.map((t) => (
              <button key={t.id} onClick={() => pickTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-sm whitespace-nowrap ${tab === t.id ? "bg-muted font-medium" : "text-muted-foreground"}`}>{t.label}</button>
            ))}
          </div>
        )}
      </div>

      <div className="md:grid md:grid-cols-[200px_minmax(0,1fr)] md:gap-8">
      <nav aria-label="Settings" className="hidden md:block sticky top-0 self-start space-y-5">
        {GROUPS.map((g) => (
          <div key={g.id}>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground px-3 mb-1">{g.label}</div>
            {g.items.map((t) => (
              <button key={t.id} onClick={() => pickTab(t.id)} aria-current={tab === t.id ? "page" : undefined}
                className={`w-full text-left px-3 py-1.5 rounded-lg text-sm transition-colors ${tab === t.id ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:text-foreground hover:bg-muted"}`}>
                {t.label}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="min-w-0">
      <div className="mb-5">
        <h2 className="text-lg font-semibold">{TABS.find((t) => t.id === tab)?.label}</h2>
        <p className="text-sm text-muted-foreground">{group.blurb}</p>
      </div>

      <div key={tab} className="space-y-8 fade-in-fast">
        {tab === "assignment" && <><SetupGuide id="assignment" /><LeadAssignment />{features?.branches && modules.includes("repair") && <BranchesCard part="crm" />}</>}
        {tab === "features" && <FeaturesCard />}
        {tab === "mobilemenu" && <MobileMenuCard />}
        {tab === "branches" && <BranchesCard part="core" />}
        {tab === "social" && <SocialInboxCard />}
        <ConnectCards tab={tab} />
        {packItems.flatMap((p) => p.items).filter((i) => i.id === tab).map((i) => <i.Component key={i.id} />)}
        {SECTIONS.filter((s) => TAB_OF[s.id] === tab).map((section) => (
          <div key={section.id} className="rounded-xl border bg-card p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold">{section.title}</h2>
              <p className="text-sm text-muted-foreground mt-0.5">{section.description}</p>
            </div>

            {section.id === "brand" && (
              <LogoUpload
                url={values["brand.logoUrl"] ?? ""}
                onChange={(url) => { handleChange("brand.logoUrl", url); refreshPublicConfig(); }}
              />
            )}

            <SetupGuide id={section.id} defaultOpen={!section.fields.some((f) => values[f.key])} />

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

            <div className="flex items-center gap-3 pt-1">
              <button
                onClick={() => saveSection(section.id, section.fields)}
                disabled={saving === section.id}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors disabled:opacity-60"
              >
                {saving === section.id ? "Saving…" : "Save"}
              </button>
              {saved === section.id && (
                <span className="text-sm text-green-600 dark:text-green-400">✓ Saved</span>
              )}
              {saveError && saving === null && (
                <span className="text-sm text-red-500">{saveError}</span>
              )}
            </div>
          </div>
        ))}
        {tab === "general" && <SetupChecklist values={values} onGo={(t) => pickTab(t as TabId)} />}
        {tab === "fields" && <><CustomFieldsManager /><FieldRules /></>}
        {tab === "account" && <AccountPane />}
        {tab === "goals" && <GoalsCard />}
        {tab === "invoice" && <InvoiceSettings />}
        {tab === "metaforms" && <><MetaMappingCard /><MetaSyncCard /></>}
        {tab === "connections" && <ConnectionsCard need={APP_CONNECTIONS[scope]} />}
        {tab === "automations" && <RulesPage app="core" embedded />}
        {tab === "gst" && <GstLookupCard />}
        {tab === "whatsapp" && <><WhatsAppConnectCard /><WhatsAppProfileCard /><WhatsAppAutoRepliesCard />{features?.waFlow && <WhatsAppFlowCard />}<WhatsAppOfficeHoursCard /><WhatsAppHistoryCard /><WhatsAppTemplatesCard /></>}
        {tab === "data" && (<><BackupCard /><ImportExportCard /><TemplatesCard /><DemoCard /><AuditCard /></>)}
        {tab === "notifications" && <EmailLogCard />}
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
      <SoundCard />
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/account" className={link}>
          <div><div className="text-sm font-medium">Your account</div><div className="text-xs text-muted-foreground">Password, two-step sign-in, this device&apos;s notifications</div></div>
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
        </Link>
        <Link href="/settings/team" className={link}>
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
