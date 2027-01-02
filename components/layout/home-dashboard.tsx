"use client";

import { InstallableApps } from "@/components/layout/installable-apps";
import { w } from "@/lib/words";
import { baseInvRole } from "@/lib/inventory-roles";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeftRight, ArrowRight, CheckCircle2, ChevronDown, CircleAlert, Clock, Cloud, Download, FileText, FolderKanban, HardDrive, KeyRound, Plus, ReceiptText, RefreshCw, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { useLiveRefresh } from "@/components/layout/use-live-refresh";
import { AppMark } from "@/components/brand/app-mark";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { appsForUser, type AppId } from "@/lib/apps";
import type { HomeData } from "@/lib/home";
import { installHref, useInstalledApps } from "@/components/system/pwa-app";
import { ownWindows } from "@/lib/app-window";
import { usePacks } from "@/components/packs/registry";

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

type Tile = { value: string | number; label: string; note?: string; tone?: "red" | "amber"; href?: string };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

/** One app in one glance: its main number, and the one thing worth knowing about it. Details live inside the app. */
function tileFor(id: AppId, d: HomeData): Tile | null {
  const { crm, invoice: inv, projects: prj, accounts: acc, inventory: stk, hr, email, calendar: cal, whatsapp: wa } = d;
  if (id === "crm" && crm) return {
    value: crm.openLeads.toLocaleString("en-IN"), label: w("Open leads"),
    ...(crm.followUpsOverdue ? { note: `${plural(crm.followUpsOverdue, "follow-up")} overdue`, tone: "red" as const } : crm.followUpsToday ? { note: `${plural(crm.followUpsToday, "follow-up")} today` } : { note: `${inr(crm.pipelineValue)} in the pipeline` }),
  };
  if (id === "invoice" && inv) return {
    value: inr(inv.outstanding, true), label: "To collect",
    ...(inv.overdueCount ? { note: `${plural(inv.overdueCount, "invoice")} overdue`, tone: "red" as const } : { note: `${inr(inv.billedMonth, true)} billed this month` }),
  };
  if (id === "projects" && prj) return {
    value: prj.activeProjects, label: "Active projects",
    ...(prj.myOverdue ? { note: `${plural(prj.myOverdue, "task")} of yours overdue`, tone: "red" as const } : prj.teamOverdue ? { note: `${plural(prj.teamOverdue, "team task")} overdue`, tone: "amber" as const } : { note: `${plural(prj.myToday, "task")} due today` }),
  };
  if (id === "accounts" && acc) return acc.limited
    ? { value: "Expenses", label: "Add and track your own", href: "/accounts/expenses" }
    : { value: inr(acc.cash, true), label: "Cash & bank", ...(acc.payable ? { note: `${inr(acc.payable, true)} to pay`, tone: "amber" as const } : { note: `${inr(acc.profitFy, true)} profit this year` }) };
  if (id === "inventory" && stk) return {
    value: stk.tracked - stk.outOfStock, label: "Items in stock",
    ...(stk.outOfStock ? { note: `${stk.outOfStock} out of stock`, tone: "red" as const } : stk.lowCount ? { note: `${stk.lowCount} low on stock`, tone: "amber" as const } : { note: stk.tracked ? "Nothing running low" : "No items tracked yet" }),
  };
  if (id === "hr" && hr) {
    if (!hr.manager) return { value: hr.outAt ? "Done" : hr.inAt ? "In" : "–", label: "My attendance", href: "/hr/me", note: !hr.linked ? "Not set up for you yet" : hr.outAt ? `Punched out ${clock(hr.outAt)}` : hr.inAt ? `Since ${clock(hr.inAt)}` : "Not punched in yet" };
    return {
      value: hr.total ? `${hr.in}/${hr.total}` : 0, label: hr.total ? "At work today" : "Staff",
      ...(hr.pending ? { note: `${plural(hr.pending, "leave request")} waiting`, tone: "amber" as const } : { note: hr.total ? `${hr.absent} absent · ${hr.late} late` : "No staff added yet" }),
    };
  }
  if (id === "email" && email) return { value: email.unread, label: "Unread emails", note: !email.mailboxes ? "No mailbox connected yet" : email.unassigned ? `${email.unassigned} not assigned` : `${email.open} open` };
  if (id === "calendar" && cal) return { value: cal.today, label: cal.today === 1 ? "Event today" : "Events today", note: cal.next ? `${clock(cal.next.at)} ${cal.next.title}` : cal.today ? "Nothing more with a set time" : "Your day is free" };
  if (id === "whatsapp" && wa) return { value: wa.sent30.toLocaleString("en-IN"), label: "Sent · 30 days", note: !wa.connected ? "Not connected yet" : wa.live ? `${plural(wa.live, "broadcast")} lined up` : `${wa.replied30.toLocaleString("en-IN")} replied` };
  return null;
}

/** On a computer each app opens in its own window, and can be installed from its tile. (Phones: More → Install apps.) */
function AppTile({ id, name, tagline, href, tile, install }: { id: AppId; name: string; tagline: string; href: string; tile: Tile | null; install: boolean }) {
  return (
    <div className="relative min-w-0">
    <Link href={tile?.href ?? href} className="m-press group flex h-full flex-col rounded-xl border bg-card p-4 min-w-0 hover:border-foreground/25 transition-colors">
      <span className="flex items-center gap-2.5 min-w-0">
        <AppMark id={id} />
        <span className="font-semibold truncate flex-1">{name}</span>
        {install ? <span className="w-5 shrink-0" aria-hidden />
          : <ArrowRight className="w-4 h-4 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity max-md:hidden" aria-hidden />}
      </span>
      {tile ? (
        <>
          <span className="mt-3 text-2xl font-semibold tabular-nums leading-tight truncate">{tile.value}</span>
          <span className="text-xs text-muted-foreground truncate">{tile.label}</span>
          {tile.note && <span title={tile.note} className={`mt-2 text-xs truncate ${tile.tone === "red" ? "font-medium text-red-600 dark:text-red-400" : tile.tone === "amber" ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{tile.note}</span>}
        </>
      ) : <span className="mt-3 text-xs text-muted-foreground line-clamp-3">{tagline}</span>}
    </Link>
    {install && (
      // A full page load, so the browser offers this app and not the page before it
      <a href={installHref(id)} aria-label={`Install ${name}`} title={`Install ${name} as its own app`}
        className="absolute right-2.5 top-4 grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
        <Download className="w-4 h-4" aria-hidden />
      </a>
    )}
    </div>
  );
}

export function HomeDashboard() {
  const { modules, licensed, loaded, brandName } = usePublicConfig();
  const { user, loading } = useCurrentUser();
  const packs = usePacks();
  const installed = useInstalledApps();
  const computer = useSyncExternalStore(() => () => {}, ownWindows, () => false);
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState("");
  const [greeting, setGreeting] = useState("Welcome");
  const [dateLabel, setDateLabel] = useState("");
  const [showAll, setShowAll] = useState(false);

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

  const actions: { label: string; href: string; icon: LucideIcon }[] = [
    { label: w("Add lead"), href: "/crm/leads/new", icon: Plus, show: has("crm") },
    { label: "New invoice", href: "/invoicing/invoices/new", icon: FileText, show: has("invoice") && invoiceRole !== "viewer" },
    { label: "New project", href: "/projects/all", icon: FolderKanban, show: has("projects") },
    { label: "Record expense", href: "/accounts/expenses/new", icon: ReceiptText, show: has("accounts") && accountsRole !== "viewer" },
    { label: "Record stock", href: "/inventory/stock", icon: ArrowLeftRight, show: has("inventory") && baseInvRole(user?.appRoles?.inventory, isAdmin) !== "viewer" },
  ].filter((a) => a.show);

  const crm = data?.crm, inv = data?.invoice, prj = data?.projects, stk = data?.inventory;
  const adm = data?.admin;
  // Industry packs' cards (e.g. Repair jobs) for people who use the app they plug into
  const packCards = packs.filter((p) => has(p.app)).flatMap((p) => (p.homeCards ?? []).map((C, i) => ({ key: `${p.id}-${i}`, C })));
  const attention = data?.attention ?? [];
  const shown = showAll ? attention : attention.slice(0, 5);
  const licenceBad = !!adm && ["expired", "invalid", "revoked", "unverified", "none"].includes(adm.licence.status);
  const licenceSoon = !!adm && (adm.licence.status === "grace" || (adm.licence.daysLeft != null && adm.licence.daysLeft <= 14));
  const backupOld = !!adm && (!adm.backup || Date.now() - Date.parse(adm.backup.at) > 3 * 864e5);
  // What an admin should look at, in words, so the Workspace section can stay closed
  const toCheck = adm ? [
    licenceBad ? "Licence needs attention" : licenceSoon && "Licence ends soon",
    backupOld && (adm.backup ? "Backup is old" : "No backup yet"),
    !!adm.update?.behind && "Update available",
  ].filter((x): x is string => !!x) : [];
  // Same kind of alert in a row (e.g. several "Pipeline needs attention") shows once with a count
  const recent: { n: HomeData["notifications"][number]; more: number }[] = [];
  for (const n of data?.notifications ?? []) {
    const g = recent.find((r) => r.n.title === n.title);
    if (g) g.more++; else if (recent.length < 4) recent.push({ n, more: 0 });
  }

  const tiles = (
    <nav aria-label="Your apps" className="grid gap-3 grid-cols-2 md:grid-cols-3">
      {apps.map((a) => <AppTile key={a.id} id={a.id} name={a.short} tagline={a.tagline} href={a.home} tile={data ? tileFor(a.id, data) : null} install={computer && !installed.includes(a.id)} />)}
    </nav>
  );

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
            {actions.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger className="max-md:hidden shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700">
                  <Plus className="w-4 h-4" /> New
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  {actions.map((a) => (
                    <DropdownMenuItem key={a.label} render={<Link href={a.href} />} className="gap-2.5 px-2.5 py-2"><a.icon className="w-4 h-4 text-indigo-600" /> {a.label}</DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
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
            {isAdmin && <Link href="/settings#plan/licence" className="rounded-lg bg-amber-600 text-white px-3 py-1.5 font-medium hover:bg-amber-700">Open licence settings</Link>}
          </div>
        )}
        {ready && !needsLicence && <InstallableApps />}
        {ready && apps.length === 0 && !needsLicence && !isAdmin && (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">You don&apos;t have access to any app yet. Ask your workspace admin to give you access.</p>
        )}


        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {/* The numbers didn't load: this is still the way into every app */}
        {!data && error && apps.length > 0 && tiles}
        {!data && !error && apps.length > 0 && (
          <div className="grid gap-3 grid-cols-2 md:grid-cols-3">{apps.map((a) => <div key={a.id} className="skeleton h-36 rounded-xl" />)}</div>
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
            {/* Every app this person can open, one small tile each */}
            {tiles}

            {/* Workspace health (admins) */}
            {adm && (
              <details className="group rounded-xl border bg-card">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
                  <ShieldCheck className={`w-4 h-4 shrink-0 ${toCheck.length ? "text-amber-600" : "text-green-600"}`} aria-hidden />
                  <span className="font-semibold">Workspace</span>
                  <span className={`truncate flex-1 ${toCheck.length ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{toCheck.length ? toCheck.join(" · ") : "Everything is running fine"}</span>
                  <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <div className="space-y-3 px-4 pb-4">
                <div className="grid gap-2 grid-cols-2 xl:grid-cols-4 text-sm">
                  <Link href="/settings#plan/licence" className="rounded-lg bg-muted/50 px-3 py-2 hover:bg-muted min-w-0">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><KeyRound className="w-3.5 h-3.5" /> Licence</span>
                    <span className={`block font-medium truncate ${licenceBad ? "text-red-600" : licenceSoon ? "text-amber-600" : ""}`}>
                      {adm.licence.status === "issuer" ? "All apps (issuer)" : adm.licence.client ?? (adm.licence.status === "none" ? "Not added" : adm.licence.status)}
                    </span>
                    <span className="block text-[11px] text-muted-foreground truncate" title={adm.licence.message}>{adm.licence.expires ? `Until ${new Date(adm.licence.expires).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : adm.licence.message}</span>
                  </Link>
                  <Link href="/settings#team" className="rounded-lg bg-muted/50 px-3 py-2 hover:bg-muted min-w-0">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Users className="w-3.5 h-3.5" /> Team</span>
                    <span className="block font-medium tabular-nums">{adm.team.active}{adm.team.seatLimit ? ` of ${adm.team.seatLimit}` : ""} active</span>
                    <span className="block text-[11px] text-muted-foreground">{adm.team.admins} admin{adm.team.admins === 1 ? "" : "s"}{adm.team.total > adm.team.active ? ` · ${adm.team.total - adm.team.active} deactivated` : ""}</span>
                  </Link>
                  <Link href="/settings#plan/updates" className="rounded-lg bg-muted/50 px-3 py-2 hover:bg-muted min-w-0">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Cloud className="w-3.5 h-3.5" /> Version</span>
                    <span className={`block font-medium ${adm.update?.behind ? "text-amber-600" : ""}`}>{!adm.update ? "Manual updates" : adm.update.state === "updating" || adm.update.state === "queued" ? "Updating…" : adm.update.behind ? `${adm.update.behind} update${adm.update.behind === 1 ? "" : "s"} available` : "Up to date"}</span>
                    <span className="block text-[11px] text-muted-foreground truncate">{adm.update?.current ? `Running ${adm.update.current}` : "No in-app updater"}</span>
                  </Link>
                  <Link href="/settings#data" className="rounded-lg bg-muted/50 px-3 py-2 hover:bg-muted min-w-0">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><HardDrive className="w-3.5 h-3.5" /> Backups</span>
                    <span className={`block font-medium ${backupOld ? "text-amber-600" : ""}`}>{adm.backup ? `Last ${ago(adm.backup.at)}` : "No backup yet"}</span>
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
                </div>
              </details>
            )}
            </div>
            <aside className="space-y-4 min-w-0">
              <section className="rounded-xl border bg-card min-w-0">
                <h2 className="flex items-center gap-2 px-4 py-3 border-b text-sm font-semibold">
                  <CircleAlert className="w-4 h-4 text-red-500" /> Needs your attention
                  <span className="ml-auto text-xs bg-muted text-muted-foreground px-1.5 py-0.5 rounded-full tabular-nums">{attention.length}</span>
                </h2>
                {attention.length === 0 ? (
                  <div className="px-4 py-5 text-center">
                    <CheckCircle2 className="w-8 h-8 mx-auto text-green-500" />
                    <p className="mt-2 font-medium">You&apos;re all caught up</p>
                    <p className="text-sm text-muted-foreground">Nothing overdue or waiting on you right now.</p>
                  </div>
                ) : (
                  <ul className="divide-y">
                    {shown.map((a, i) => (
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
                {attention.length > 5 && (
                  <button type="button" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll} className="w-full border-t px-4 py-2.5 text-xs font-medium text-indigo-600 hover:bg-muted/50 dark:text-indigo-400">
                    {showAll ? "Show fewer" : `Show all ${attention.length}`}
                  </button>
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
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
