import {
  Blocks, Bot, Boxes, Building2, Database, FileText, FolderKanban, Goal, House, KeyRound, LayoutTemplate, MapPin, Megaphone, MessageCircle,
  MessagesSquare, MousePointerClick, PanelBottom, Receipt, Route, SearchCheck, Mail, ListTree, UserCog, Users, Wallet, Wrench, Zap, Share2, type LucideIcon,
} from "lucide-react";

export type TabId = `pack:${string}` | "overview" | "plan" | "mobilemenu" | "team" | "goals" | "general" | "data" | "assignment" | "meta" | "google" | "whatsapp" | "notifications" | "tracking" | "invoice" | "fields" | "automations" | "gst" | "ai" | "signin" | "social" | "projects" | "inventory" | "accounts" | "hr" | "linkedin";

export type Item = { id: TabId; label: string; blurb: string; icon: LucideIcon; keywords?: string; module?: string };
export type Tone = "blue" | "violet" | "green" | "amber" | "slate";
export type Group = { id: string; label: string; tone: Tone; items: Item[] };
export type SubTab = { id: string; label: string; keywords?: string };

/**
 * One settings hub for every app, grouped by what you're trying to do. An item tied to an app (module) or
 * industry pack shows only once that is added. Pack items say which group they join (`hub` = a group id here).
 */
export const HUB: Group[] = [
  { id: "overview", label: "Overview", tone: "slate", items: [
    { id: "overview", label: "Overview", blurb: "What's set up, what's left, and where everything is", icon: House, keywords: "setup checklist home" },
  ] },
  { id: "business", label: "Workspace", tone: "blue", items: [
    { id: "general", label: "Company profile", blurb: "Your name, logo and the details printed on documents", icon: Building2, keywords: "name business" },
    { id: "team", label: "Team", blurb: "Add people and choose what each one can see", icon: Users, keywords: "users people staff roles access invite password" },
    { id: "mobilemenu", label: "Mobile menu", blurb: "Choose the shortcuts in the phone's bottom bar", icon: PanelBottom, keywords: "phone bottom bar navigation" },
    { id: "plan", label: "Plan & apps", blurb: "The apps you use, your licence and updates", icon: Blocks },
  ] },
  { id: "messaging", label: "Channels", tone: "green", items: [
    { id: "whatsapp", label: "WhatsApp", blurb: "Connect your number, then set replies, hours and templates", icon: MessageCircle, keywords: "cloud api" },
    { id: "social", label: "Instagram & Facebook", blurb: "Answer DMs, Messenger and comments from one inbox", icon: MessagesSquare, keywords: "dm messenger comments social inbox page" },
    { id: "notifications", label: "Email & push", blurb: "How the app sends email and alerts your team", icon: Mail, keywords: "notifications" },
  ] },
  { id: "sales", label: "Sales", tone: "violet", items: [
    { id: "fields", label: "Pipeline & fields", blurb: "Extra lead fields and values that fill themselves in", icon: ListTree, module: "crm", keywords: "custom fields required rules stages" },
    { id: "assignment", label: "Lead assignment", blurb: "Decide who gets each new lead", icon: Route, module: "crm", keywords: "round robin owner routing pin branch one open lead" },
    { id: "goals", label: "Goals & rewards", blurb: "Team targets, points and the leaderboard", icon: Goal, module: "crm", keywords: "targets points game leaderboard" },
  ] },
  { id: "marketing", label: "Marketing", tone: "amber", items: [
    { id: "meta", label: "Meta", blurb: "Lead ads in, conversions back out to your Pixel", icon: Megaphone, keywords: "facebook instagram" },
    { id: "google", label: "Google", blurb: "Google Ads conversions, Analytics and other Google products", icon: MousePointerClick, keywords: "google ads conversions gclid analytics ga4 measurement search console seo merchant center shopping business profile reviews" },
    { id: "linkedin", label: "LinkedIn", blurb: "Connect your LinkedIn account and company page", icon: Share2, keywords: "linkedin connect company page" },
    { id: "tracking", label: "Website & tracking", blurb: "Website forms, the WordPress plugin and ad tracking", icon: LayoutTemplate, module: "crm", keywords: "website form wordpress plugin utm marketing hub key" },
  ] },
  { id: "operations", label: "Finance & operations", tone: "blue", items: [
    { id: "invoice", label: "Invoice numbering", blurb: "Number series, due days and default terms", icon: Receipt, module: "invoice", keywords: "billing prefix series number due days terms notes quote" },
    { id: "accounts", label: "Accounts", blurb: "When your books start, locking and importing", icon: Wallet, module: "accounts", keywords: "finance" },
    { id: "projects", label: "Projects", blurb: "Task columns and project templates", icon: FolderKanban, module: "projects", keywords: "board columns templates" },
    { id: "inventory", label: "Inventory", blurb: "Stock rules, locations and purchase orders", icon: Boxes, module: "inventory", keywords: "stock locations warehouse low stock negative purchase order approval manufacturing" },
    { id: "hr", label: "HR", blurb: "Shifts, leave, holidays, punch-in and PF/ESI", icon: UserCog, module: "hr", keywords: "attendance shift leave holiday weekly off selfie punch location workplace payroll pf esi professional tax overtime" },
  ] },
  { id: "automation", label: "Automation & AI", tone: "violet", items: [
    { id: "automations", label: "Automations", blurb: "Rules that do routine work across your apps", icon: Zap, keywords: "rules triggers workflow" },
    { id: "ai", label: "AI", blurb: "AI models, what they do by themselves and what they know", icon: Bot, keywords: "ai api key gemini claude openai model business knowledge teach learn" },
  ] },
  { id: "security", label: "Security & data", tone: "slate", items: [
    { id: "signin", label: "Google sign-in", blurb: "Let your team sign in with their Google account", icon: KeyRound, keywords: "oauth login sso security" },
    { id: "gst", label: "GST lookup", blurb: "Fill in company details from a GSTIN", icon: SearchCheck, keywords: "gstin api" },
    { id: "data", label: "Data & logs", blurb: "Backups, import and export, and who changed what", icon: Database },
  ] },
];

/** Icon and description for the items industry packs add (they only bring a label) */
export const PACK_INFO: Record<string, { icon: LucideIcon; blurb: string }> = {
  "pack:repair": { icon: Wrench, blurb: "Job statuses, technicians and job sheets" },
  "pack:branches": { icon: MapPin, blurb: "Your shops, their details and who works in each" },
};
export const PACK_ICON_FALLBACK = FileText;

/** Long pages split into sub-tabs (#whatsapp/flow). The first is the default. Search finds each one by its own words. */
export const SUBTABS: Partial<Record<TabId, SubTab[]>> = {
  general: [
    { id: "branding", label: "Branding", keywords: "name logo brand colour color support email" },
    { id: "documents", label: "Invoice details", keywords: "address gstin gst pan bank upi signature tax compliance e-invoice" },
  ],
  plan: [
    { id: "apps", label: "Apps", keywords: "products modules install turn on off pack" },
    { id: "licence", label: "Licence", keywords: "license key plan seats" },
    { id: "updates", label: "Updates", keywords: "version upgrade update now" },
  ],
  whatsapp: [
    { id: "connection", label: "Connection", keywords: "phone number token webhook verify secret profile" },
    { id: "replies", label: "Auto-replies", keywords: "auto reply welcome keyword stop" },
    { id: "flow", label: "Question flow", keywords: "bot questions" },
    { id: "hours", label: "Office hours", keywords: "out of office away closed" },
    { id: "templates", label: "Templates", keywords: "approved message template" },
    { id: "history", label: "History", keywords: "business app sync old chats" },
  ],
  meta: [
    { id: "ads", label: "Pixel & lead ads", keywords: "conversions api capi instant forms" },
    { id: "forms", label: "Lead form mapping", keywords: "instant form questions sync missed leads" },
  ],
  notifications: [
    { id: "email", label: "Email", keywords: "smtp mail outgoing log gmail outlook zoho" },
    { id: "push", label: "Push & sound", keywords: "vapid sound alert browser" },
  ],
  accounts: [
    { id: "books", label: "Books & locking", keywords: "start lock period opening balance deposit bank" },
    { id: "import", label: "Import from other software", keywords: "tally zoho busy quickbooks migrate" },
  ],
  data: [
    { id: "backups", label: "Backups", keywords: "backup restore snapshot download" },
    { id: "import", label: "Import & export", keywords: "csv leads excel" },
    { id: "replies", label: "Saved replies", keywords: "message templates quick reply" },
    { id: "audit", label: "Activity log", keywords: "audit history who changed" },
    { id: "demo", label: "Sample data", keywords: "demo test" },
  ],
};

/** Old tab names (bookmarks, links in emails and guides) → where that now lives, with its sub-tab if it has one */
export const ALIAS: Record<string, string> = {
  account: "plan/updates", licence: "plan/licence", connections: "overview", metaforms: "meta/forms", branches: "pack:branches", repair: "pack:repair", brand: "general",
};

export type Hit = { item: Item; group: Group; sub?: SubTab };

/** Search by name, group or everyday words ("logo", "STOP", "PIN"). Names that start with what was typed come first. */
export function searchSettings(groups: Group[], subsOf: (t: TabId) => SubTab[], query: string): Hit[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const has = (...parts: (string | undefined)[]) => { const text = parts.join(" ").toLowerCase(); return words.every((w) => text.includes(w)); };
  const found: (Hit & { rank: number })[] = [];
  const rank = (label: string) => (label.toLowerCase().startsWith(words[0]) ? 0 : has(label) ? 1 : 2);
  for (const group of groups) for (const item of group.items) {
    if (has(item.label, item.keywords, group.label)) found.push({ item, group, rank: rank(item.label) });
    // A sub-tab is listed only when its own words add something the page's name alone doesn't
    for (const sub of subsOf(item.id)) if (has(item.label, sub.label, sub.keywords) && !has(item.label)) found.push({ item, group, sub, rank: rank(sub.label) });
  }
  return found.sort((a, b) => a.rank - b.rank).map(({ item, group, sub }) => ({ item, group, sub }));
}
