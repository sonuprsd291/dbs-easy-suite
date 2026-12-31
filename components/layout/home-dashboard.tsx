"use client";

import { InstallableApps } from "@/components/layout/installable-apps";
import { w } from "@/lib/words";
import { baseInvRole } from "@/lib/inventory-roles";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, ArrowLeftRight, ArrowRight, BookOpenCheck, Boxes, BookUser, CheckCircle2, CircleAlert, Clock, Cloud, FileText, FolderKanban, HardDrive,
  Kanban, KeyRound, MessagesSquare, Plus, ReceiptText, RefreshCw, Settings, ShieldCheck, Users, Wallet, type LucideIcon,
  UsersRound,
  Mail,
  CalendarDays,
  Megaphone,
  MessageCircle,
} from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { useLiveRefresh } from "@/components/layout/use-live-refresh";
import { APPS, appsForUser, type AppId } from "@/lib/apps";
import type { HomeData } from "@/lib/home";
import { usePacks } from "@/components/packs/registry";

const APP_ICON: Record<AppId, LucideIcon> = { crm: Kanban, invoice: FileText, projects: FolderKanban, accounts: BookOpenCheck, inventory: Boxes, hr: UsersRound, email: Mail, calendar: CalendarDays, paid: Megaphone, whatsapp: MessageCircle };

/** ₹ in Indian short form: ₹4.2L, ₹1.3Cr, ₹950. `paise` for invoice/accounts amounts. */
function inr(value: number | null | undefined, paise = false) {
  if (value == null || Number.isNaN(value)) return "–";
  const r = paise ? value / 100 : value;
  const a = Math.abs(r), sign = r < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(a >= 1e8 ? 0 : 1)}Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L`;
  if (a >= 1e3) return `${sign}₹${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K`;
  return `${sign}₹${Math.round(a).toLocaleString("en-IN")}`;
}
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d}d ago` : new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

const TONE = {
  red: "bg-red-500", amber: "bg-amber-500", blue: "bg-indigo-500", green: "bg-green-500",
} as const;

function Stat({ label, value, sub, href, tone }: { label: string; value: string | number; sub?: string; href?: string; tone?: "red" | "amber" | "green" }) {
  const body = (
    <>
      <dt className="text-xs text-muted-foreground truncate">{label}</dt>
      <dd className={`text-lg font-semibold tabular-nums leading-tight ${tone === "red" ? "text-red-600 dark:text-red-400" : tone === "amber" ? "text-amber-600 dark:text-amber-400" : tone === "green" ? "text-green-600 dark:text-green-400" : ""}`}>{value}</dd>
      {sub && <dd className="text-[11px] text-muted-foreground truncate">{sub}</dd>}
    </>
  );
  const cls = "rounded-lg bg-muted/50 px-3 py-2 min-w-0 block";
  return href ? <Link href={href} className={`${cls} hover:bg-muted transition-colors`}>{body}</Link> : <div className={cls}>{body}</div>;
}

function AppCard({ id, title, href, children, color, wide }: { id: AppId; title: string; href: string; children: React.ReactNode; color: string; wide?: boolean }) {
  const Icon = APP_ICON[id];
  return (
    <section className="rounded-xl border bg-card p-4 space-y-3 min-w-0">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg grid place-items-center text-white shrink-0" style={{ backgroundColor: color }}><Icon className="w-4 h-4" /></span>
        <h2 className="font-semibold mr-auto truncate">{title}</h2>
        <Link href={href} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Open <ArrowRight className="w-3 h-3" /></Link>
      </div>
      <dl className={`grid grid-cols-2 gap-2 ${wide ? "sm:grid-cols-4" : ""}`}>{children}</dl>
    </section>
  );
}

export function HomeDashboard() {
  const { modules, licensed, loaded, brandName, brandColor } = usePublicConfig();
  const { user, loading } = useCurrentUser();
  const packs = usePacks();
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState("");
  const [greeting, setGreeting] = useState("Welcome");
  const [dateLabel, setDateLabel] = useState("");

  const load = useCallback(() => {
    fetch("/api/home", { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error(); setData(await r.json()); setError(""); })
      .catch(() => setError("Couldn't load the dashboard. Check your connection and refresh."));
    const h = new Date().getHours();
    setGreeting(h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening");
    setDateLabel(new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }));
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(load);

  const ready = loaded && !loading;
  const apps = ready ? appsForUser(modules, user) : [];
  const has = (id: AppId) => apps.some((a) => a.id === id);
  const isAdmin = user?.role === "admin";
  const needsLicence = ready && licensed?.length === 0;
  const accountsRole = isAdmin ? "accountant" : user?.appRoles?.accounts ?? "staff";
  const invoiceRole = isAdmin ? "accountant" : user?.appRoles?.invoice ?? "sales";

  const actions: { label: string; href: string; icon: LucideIcon; show: boolean }[] = [
    { label: w("Add lead"), href: "/crm/leads/new", icon: Plus, show: has("crm") },
    { label: "New invoice", href: "/invoicing/invoices/new", icon: FileText, show: has("invoice") && invoiceRole !== "viewer" },
    { label: "New project", href: "/projects/all", icon: FolderKanban, show: has("projects") },
    { label: "Record expense", href: "/accounts/expenses/new", icon: ReceiptText, show: has("accounts") && accountsRole !== "viewer" },
    { label: "Record stock", href: "/inventory/stock", icon: ArrowLeftRight, show: has("inventory") && baseInvRole(user?.appRoles?.inventory, isAdmin) !== "viewer" },
    { label: "Contacts", href: "/contacts", icon: BookUser, show: apps.length > 0 },
    { label: "Team Chat", href: "/team-chat", icon: MessagesSquare, show: apps.length > 0 },
  ];

  const crm = data?.crm, inv = data?.invoice, prj = data?.projects, acc = data?.accounts, stk = data?.inventory;
  const adm = data?.admin;
  // Industry packs' cards (e.g. Repair jobs) for people who use the app they plug into
  const packCards = packs.filter((p) => has(p.app)).flatMap((p) => (p.homeCards ?? []).map((C, i) => ({ key: `${p.id}-${i}`, C })));
  const cardCount = [crm, inv, prj, acc, stk].filter(Boolean).length;
  // Same kind of alert in a row (e.g. several "Pipeline needs attention") shows once with a count
  const recent: { n: HomeData["notifications"][number]; more: number }[] = [];
  for (const n of data?.notifications ?? []) {
    const g = recent.find((r) => r.n.title === n.title);
    if (g) g.more++; else if (recent.length < 6) recent.push({ n, more: 0 });
  }

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto w-full p-4 md:p-6 space-y-5">
        <header className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className="mr-auto min-w-0">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{brandName}</p>
            <h1 className="text-2xl font-bold">{greeting}{user ? `, ${user.name.split(" ")[0]}` : ""}</h1>
            <p className="text-sm text-muted-foreground">{dateLabel}</p>
          </div>
          <div className="flex items-center gap-2 max-w-full min-w-0">
            {actions.some((a) => a.show) && (
              <nav aria-label="Quick actions" className="flex gap-2 overflow-x-auto min-w-0 [scrollbar-width:none] max-md:hidden">
                {actions.filter((a) => a.show).map((a, i) => (
                  <Link key={a.label} href={a.href} className={`shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm font-medium ${i === 0 ? "bg-indigo-600 text-white hover:bg-indigo-700" : "border bg-card hover:bg-muted"}`}>
                    <a.icon className={`w-4 h-4 ${i === 0 ? "" : "text-indigo-600"}`} /> {a.label}
                  </Link>
                ))}
              </nav>
            )}
            <button onClick={load} className="shrink-0 h-9 w-9 inline-flex items-center justify-center rounded-lg border bg-card text-muted-foreground hover:text-foreground hover:bg-muted" aria-label="Refresh dashboard" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </header>

        {needsLicence && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-4 flex flex-wrap items-center gap-3 text-sm">
            <KeyRound className="w-5 h-5 text-amber-600 shrink-0" />
            <p className="flex-1 min-w-48">Add a licence key to unlock your apps.{!isAdmin && " Ask your workspace admin to activate it."}</p>
            {isAdmin && <Link href="/settings#licence" className="rounded-lg bg-amber-600 text-white px-3 py-1.5 font-medium hover:bg-amber-700">Open licence settings</Link>}
          </div>
        )}
        {ready && !needsLicence && <InstallableApps />}
        {ready && apps.length === 0 && !needsLicence && !isAdmin && (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">You don&apos;t have access to any app yet. Ask your workspace admin to give you access.</p>
        )}


        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {!data && !error && apps.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-40 rounded-xl" />)}</div>
        )}

        {/* Phones: what needs you today, across apps, in one card */}
        {data && (() => {
          const tiles = [
            crm && { n: crm.followUpsOverdue + crm.followUpsToday, label: "Follow-ups", href: "/crm/today", red: crm.followUpsOverdue > 0 },
            inv && { n: inv.overdueCount, label: "Overdue bills", href: "/invoicing/invoices", red: inv.overdueCount > 0 },
            prj && { n: prj.myOverdue + prj.myToday, label: "Project tasks", href: "/projects/tasks", red: prj.myOverdue > 0 },
            stk && { n: stk.lowCount + stk.outOfStock, label: "Low stock", href: "/inventory/items?low=1", red: stk.outOfStock > 0 },
          ].filter(Boolean).slice(0, 3) as { n: number; label: string; href: string; red: boolean }[];
          if (!tiles.length) return null;
          const total = tiles.reduce((t, x) => t + x.n, 0);
          return (
            <section aria-label="Needs you today" className="md:hidden rounded-3xl bg-[#0b1b3a] p-4 text-white shadow-[0_10px_30px_-12px_rgba(11,27,58,.6)]">
              <div className="flex items-center justify-between text-[13px]"><span className="text-[#b6c3df]">Needs you today</span><span className="font-semibold text-[#93bbfd]">{total ? `${total} open` : "All clear"}</span></div>
              <div className={`mt-3 grid gap-2 ${tiles.length === 3 ? "grid-cols-3" : tiles.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
                {tiles.map((t) => (
                  <Link key={t.label} href={t.href} className="m-press rounded-2xl bg-white/[.07] p-3">
                    <span className={`block font-heading text-2xl font-extrabold tabular-nums ${t.red ? "text-red-300" : ""}`}>{t.n}</span>
                    <span className="block text-xs text-[#b6c3df]">{t.label}</span>
                  </Link>
                ))}
              </div>
            </section>
          );
        })()}

        {data && (
          <div className="grid gap-4 lg:grid-cols-3 items-start">
            <div className="lg:col-span-2 space-y-4 min-w-0">
            {/* An industry pack's card comes first: it's what this business runs on every day */}
            {packCards.map(({ key, C }) => <C key={key} />)}
            {/* One card per app */}
            <div className={`grid gap-4 ${cardCount - packCards.length > 1 ? "md:grid-cols-2" : ""}`}>
              {crm && (
                <AppCard id="crm" title="CRM" href="/crm/today" color={brandColor} wide={cardCount === 1}>
                  <Stat label={w("Open leads")} value={crm.openLeads.toLocaleString("en-IN")} sub={`${inr(crm.pipelineValue)} in the pipeline`} href="/crm/pipeline" />
                  <Stat label="Follow-ups" value={crm.followUpsOverdue ? `${crm.followUpsOverdue} overdue` : crm.followUpsToday} sub={crm.followUpsOverdue ? `${crm.followUpsToday} more today` : "due today"} tone={crm.followUpsOverdue ? "red" : undefined} href="/crm/today" />
                  <Stat label="Won · last 30 days" value={crm.won30 ?? "–"} sub={crm.wonValue30 != null ? `${inr(crm.wonValue30)}${crm.winRate30 != null ? ` · ${Math.round(crm.winRate30)}% win rate` : ""}` : undefined} tone="green" href="/crm/dashboard" />
                  <Stat label={w("New leads · 30 days")} value={crm.newLeads30 ?? "–"} sub={`${crm.untouched} not contacted · ${crm.idle} gone quiet`} tone={crm.idle ? "amber" : undefined} href="/crm/today" />
                  {crm.stages.length > 0 && (
                    <div className="col-span-full pt-1" aria-label={w("Leads by stage")}>
                      <div className="flex h-2 rounded-full overflow-hidden bg-muted">
                        {crm.stages.filter((s) => s.count).map((s) => <span key={s.name} style={{ backgroundColor: s.color, flexGrow: s.count }} title={`${s.name}: ${s.count}`} />)}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                        {crm.stages.filter((s) => s.count).map((s) => (
                          <span key={s.name} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />{s.name} <b className="font-medium text-foreground tabular-nums">{s.count}</b></span>
                        ))}
                      </div>
                    </div>
                  )}
                </AppCard>
              )}
              {inv && (
                <AppCard id="invoice" title="Billing" href="/invoicing" color={brandColor} wide={cardCount === 1}>
                  <Stat label="Outstanding" value={inr(inv.outstanding, true)} sub="to collect" href="/invoicing/invoices" />
                  <Stat label="Overdue" value={inr(inv.overdue, true)} sub={`${inv.overdueCount} invoice${inv.overdueCount === 1 ? "" : "s"}`} tone={inv.overdueCount ? "red" : undefined} href="/invoicing/invoices" />
                  <Stat label="Billed this month" value={inr(inv.billedMonth, true)} sub={`${inr(inv.collectedMonth, true)} collected`} tone="green" href="/invoicing/reports" />
                  <Stat label="Open quotes" value={inv.quotesOpen} sub={`${inr(inv.quotesOpenValue, true)} · ${inv.drafts} draft${inv.drafts === 1 ? "" : "s"}`} href="/invoicing/invoices" />
                  {inv.recent.length > 0 && (
                    <ul className="col-span-full divide-y rounded-lg border text-sm">
                      {inv.recent.map((r) => (
                        <li key={r.id}><Link href={`/invoicing/invoices/${r.id}`} className="flex items-center gap-2 px-3 py-1.5 hover:bg-muted/50 min-w-0">
                          <span className="font-medium shrink-0">{r.number}</span>
                          <span className="text-muted-foreground truncate flex-1">{r.customer}</span>
                          <span className="tabular-nums shrink-0">{inr(r.total, true)}</span>
                          <span className={`text-[11px] rounded-full px-1.5 shrink-0 capitalize ${r.status === "overdue" ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300" : r.status === "paid" ? "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300" : "bg-muted text-muted-foreground"}`}>{r.status}</span>
                        </Link></li>
                      ))}
                    </ul>
                  )}
                </AppCard>
              )}
              {prj && (
                <AppCard id="projects" title="Projects" href="/projects" color={brandColor} wide={cardCount === 1}>
                  <Stat label="Active projects" value={prj.activeProjects} sub={`${prj.retainers} retainer${prj.retainers === 1 ? "" : "s"}`} href="/projects/all" />
                  <Stat label="My tasks" value={prj.myOverdue ? `${prj.myOverdue} overdue` : prj.myToday} sub={prj.myOverdue ? `${prj.myToday} due today` : "due today"} tone={prj.myOverdue ? "red" : undefined} href="/projects/tasks" />
                  <Stat label="Team overdue" value={prj.teamOverdue} sub="tasks past their date" tone={prj.teamOverdue ? "amber" : undefined} href="/projects" />
                  <Stat label="My hours · 7 days" value={`${prj.hoursWeek}h`} sub="time logged" href="/projects/tasks" />
                </AppCard>
              )}
              {acc && (
                <AppCard id="accounts" title="Accounts" href={acc.limited ? "/accounts/expenses" : "/accounts"} color={brandColor} wide={cardCount === 1}>
                  {acc.limited ? (
                    <div className="col-span-full text-sm text-muted-foreground flex items-center gap-2"><Wallet className="w-4 h-4" /> Add and track your own expenses. <Link href="/accounts/expenses/new" className="text-indigo-600 hover:underline">Record one</Link></div>
                  ) : (
                    <>
                      <Stat label="Cash & bank" value={inr(acc.cash, true)} sub="all accounts today" href="/accounts/banking" />
                      <Stat label="Profit this year" value={inr(acc.profitFy, true)} sub={`${inr(acc.incomeFy, true)} income`} tone={acc.profitFy < 0 ? "red" : "green"} href="/accounts/reports" />
                      <Stat label="Customers owe" value={inr(acc.receivable, true)} sub="receivable" href="/accounts/customers" />
                      <Stat label="You owe" value={inr(acc.payable, true)} sub={`GST due ${inr(acc.gstDue, true)}`} tone={acc.payable ? "amber" : undefined} href="/accounts/bills" />
                    </>
                  )}
                </AppCard>
              )}
              {stk && (
                <AppCard id="inventory" title="Inventory" href="/inventory" color={brandColor} wide={cardCount === 1}>
                  <Stat label="Items in stock" value={stk.tracked - stk.outOfStock} sub={`of ${stk.tracked} tracked`} href="/inventory/items" />
                  <Stat label="Low stock" value={stk.lowCount} sub={stk.outOfStock ? `${stk.outOfStock} out of stock` : "at or below reorder level"} tone={stk.lowCount ? "amber" : undefined} href="/inventory/items?low=1" />
                  {stk.value != null && <Stat label="Stock value" value={inr(stk.value, true)} sub="at cost" href="/inventory" />}
                  <Stat label="Locations" value={stk.locations} sub="stores and warehouses" href="/inventory/settings" />
                </AppCard>
              )}
            </div>

            {/* Workspace health (admins) */}
            {adm && (
              <section className="rounded-xl border bg-card p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  <h2 className="font-semibold mr-auto">Workspace</h2>
                  <Link href="/settings" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><Settings className="w-3 h-3" /> Settings</Link>
                </div>
                <div className="grid gap-2 grid-cols-2 xl:grid-cols-4 text-sm">
                  <Link href="/settings#licence" className="rounded-lg bg-muted/50 px-3 py-2 hover:bg-muted min-w-0">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><KeyRound className="w-3.5 h-3.5" /> Licence</span>
                    <span className={`block font-medium truncate ${["expired", "invalid", "revoked", "unverified", "none"].includes(adm.licence.status) ? "text-red-600" : adm.licence.status === "grace" || (adm.licence.daysLeft != null && adm.licence.daysLeft <= 14) ? "text-amber-600" : ""}`}>
                      {adm.licence.status === "issuer" ? "All apps (issuer)" : adm.licence.client ?? (adm.licence.status === "none" ? "Not added" : adm.licence.status)}
                    </span>
                    <span className="block text-[11px] text-muted-foreground truncate" title={adm.licence.message}>{adm.licence.expires ? `Until ${new Date(adm.licence.expires).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : adm.licence.message}</span>
                  </Link>
                  <Link href="/settings#team" className="rounded-lg bg-muted/50 px-3 py-2 hover:bg-muted min-w-0">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Users className="w-3.5 h-3.5" /> Team</span>
                    <span className="block font-medium tabular-nums">{adm.team.active}{adm.team.seatLimit ? ` of ${adm.team.seatLimit}` : ""} active</span>
                    <span className="block text-[11px] text-muted-foreground">{adm.team.admins} admin{adm.team.admins === 1 ? "" : "s"}{adm.team.total > adm.team.active ? ` · ${adm.team.total - adm.team.active} deactivated` : ""}</span>
                  </Link>
                  <Link href="/settings#account" className="rounded-lg bg-muted/50 px-3 py-2 hover:bg-muted min-w-0">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Cloud className="w-3.5 h-3.5" /> Version</span>
                    <span className={`block font-medium ${adm.update?.behind ? "text-amber-600" : ""}`}>{!adm.update ? "Manual updates" : adm.update.state === "updating" || adm.update.state === "queued" ? "Updating…" : adm.update.behind ? `${adm.update.behind} update${adm.update.behind === 1 ? "" : "s"} available` : "Up to date"}</span>
                    <span className="block text-[11px] text-muted-foreground truncate">{adm.update?.current ? `Running ${adm.update.current}` : "No in-app updater"}</span>
                  </Link>
                  <Link href="/settings#data" className="rounded-lg bg-muted/50 px-3 py-2 hover:bg-muted min-w-0">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><HardDrive className="w-3.5 h-3.5" /> Backups</span>
                    <span className={`block font-medium ${!adm.backup || Date.now() - Date.parse(adm.backup.at) > 3 * 864e5 ? "text-amber-600" : ""}`}>{adm.backup ? `Last ${ago(adm.backup.at)}` : "No backup yet"}</span>
                    <span className="block text-[11px] text-muted-foreground">{adm.backup ? `${adm.backup.count} kept on the server` : "Make one in Data & logs"}</span>
                  </Link>
                </div>
                <div className="flex flex-wrap gap-2">
                  {adm.connections.map((c) => (
                    <Link key={c.id} href={c.href} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs hover:bg-muted ${c.ok ? "" : "border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300"}`}>
                      {c.ok ? <CheckCircle2 className="w-3.5 h-3.5 text-green-600" /> : <AlertTriangle className="w-3.5 h-3.5" />} {c.label}{c.ok ? "" : ": not set up"}
                    </Link>
                  ))}
                </div>
              </section>
            )}
            </div>
            <aside className="space-y-4 min-w-0">
              <section className="rounded-xl border bg-card min-w-0">
                <h2 className="flex items-center gap-2 px-4 py-3 border-b text-sm font-semibold">
                  <CircleAlert className="w-4 h-4 text-red-500" /> Needs your attention
                  <span className="ml-auto text-xs bg-muted text-muted-foreground px-1.5 py-0.5 rounded-full tabular-nums">{data.attention.length}</span>
                </h2>
                {data.attention.length === 0 ? (
                  <div className="px-4 py-5 text-center">
                    <CheckCircle2 className="w-8 h-8 mx-auto text-green-500" />
                    <p className="mt-2 font-medium">You&apos;re all caught up</p>
                    <p className="text-sm text-muted-foreground">Nothing overdue or waiting on you right now.</p>
                  </div>
                ) : (
                  <ul className="divide-y">
                    {data.attention.map((a, i) => (
                      <li key={i}>
                        <Link href={a.href} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/50 min-w-0">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${TONE[a.tone]}`} aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium truncate">{w(a.title)}</span>
                            <span className="block text-xs text-muted-foreground truncate">{w(a.detail)}</span>
                          </span>
                          <span className="text-[11px] rounded-full bg-muted px-2 py-0.5 text-muted-foreground shrink-0">{a.app}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="rounded-xl border bg-card min-w-0">
                <h2 className="flex items-center gap-2 px-4 py-3 border-b text-sm font-semibold"><Clock className="w-4 h-4 text-indigo-500" /> Recent activity
</h2>
                {recent.length === 0 ? <p className="px-4 py-6 text-sm text-center text-muted-foreground">Nothing yet.</p> : (
                  <ul className="divide-y">
                    {recent.map(({ n, more }) => {
                      const row = (
                        <span className="flex gap-3 px-4 py-2.5 min-w-0">
                          <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${n.read ? "bg-muted-foreground/30" : "bg-indigo-500"}`} aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className={`block text-sm truncate ${n.read ? "" : "font-medium"}`}>{w(n.title)}{more > 0 && <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">+{more} more</span>}</span>
                            {n.body && <span className="block text-xs text-muted-foreground truncate">{n.body}</span>}
                          </span>
                          <span className="text-[11px] text-muted-foreground shrink-0">{ago(n.at)}</span>
                        </span>
                      );
                      return <li key={n.id}>{n.url ? <Link href={n.url} className="block hover:bg-muted/50">{row}</Link> : row}</li>;
                    })}
                  </ul>
                )}
              </section>
              {apps.length > 0 && (
                <section className="rounded-xl border bg-card min-w-0">
                  <h2 className="px-4 py-3 border-b text-sm font-semibold">Your apps</h2>
                  <ul className="p-1.5">
                    {apps.map((a) => {
                      const Icon = APP_ICON[a.id];
                      return (
                        <li key={a.id}><Link href={a.home} className="flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-muted min-w-0">
                          <span className="w-8 h-8 rounded-lg grid place-items-center shrink-0 text-white" style={{ backgroundColor: brandColor }}><Icon className="w-4 h-4" /></span>
                          <span className="min-w-0 flex-1"><span className="block text-sm font-medium truncate">{a.name}</span><span className="block text-xs text-muted-foreground truncate">{a.tagline}</span></span>
                          <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
                        </Link></li>
                      );
                    })}
                    <li><Link href="/team-chat" className="flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-muted min-w-0">
                      <span className="relative w-8 h-8 rounded-lg grid place-items-center shrink-0 text-white" style={{ backgroundColor: brandColor }}>
                        <MessagesSquare className="w-4 h-4" />
                        {!!data.chatUnread && <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-red-500 text-[10px] leading-4 text-center">{data.chatUnread > 9 ? "9+" : data.chatUnread}</span>}
                      </span>
                      <span className="min-w-0 flex-1"><span className="block text-sm font-medium">Team Chat</span><span className="block text-xs text-muted-foreground truncate">Talk to teammates and share work</span></span>
                      <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
                    </Link></li>
                  </ul>
                  {isAdmin && APPS.length > apps.length && !needsLicence && <p className="px-4 pb-3 text-xs text-muted-foreground">More apps: Settings → Overview → Products.</p>}
                </section>
              )}
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
