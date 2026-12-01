"use client";

import { BusyShortcuts } from "@/components/shortcuts/shortcuts";
import Link from "next/link";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { UpdateNotice } from "@/components/settings/updates";
import { BellButton, NotificationPanel, useNotifications } from "./notification-bell";
import { FolderKanban, Package, BarChart3, SlidersHorizontal, LayoutGrid, ChevronsUpDown, FileText, BookUser, CalendarCheck, Zap, LayoutDashboard, Kanban, ListChecks, MessageSquare, MessagesSquare, Bell, Settings, Users, LogOut, KeyRound, Mail, Menu, X, PanelLeftClose, PanelLeftOpen, Repeat, ReceiptText, Landmark, Percent, Truck, BookOpen, ListTree, HandCoins, Banknote, Megaphone, House, Boxes, ArrowLeftRight, History, ShoppingCart, Factory, BellRing, BellPlus, BellOff, UserRound, AtSign } from "lucide-react";
import { useState, useEffect, useCallback } from "react";
import { useCurrentUser, logout } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { Skeleton } from "@/components/ui/skeleton";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { useSidebarCollapsed } from "./use-sidebar-collapsed";
import { enablePush, getPushState } from "@/lib/push-client";
import { celebrate } from "@/lib/celebrate";
import { TabTitle } from "@/components/layout/tab-title";
import { moduleOn } from "@/lib/modules";
import { arrange } from "@/lib/mobile-menu";
import { APPS, appOf, appsForUser, userHasApp, type AppId } from "@/lib/apps";
import { useRouter } from "next/navigation";
import { baseInvRole } from "@/lib/inventory-roles";
import { PACKS, easyFor, packMobileBar, packRoleHome, useApplyWords } from "@/components/packs/registry";

export type NavItem = { icon: typeof Zap; label: string; href: string; admin: boolean; more?: boolean; module?: string; app?: AppId; roles?: string[]; group?: string; packRole?: string; feature?: string; visible?: (user: { role: string; appRoles?: Record<string, string | undefined> }) => boolean };
const BASE_NAV: NavItem[] = [
  { icon: House, label: "Home", href: "/apps", admin: false },
  { icon: CalendarCheck, label: "Today", href: "/crm/today", admin: false, module: "crm", app: "crm" },
  { icon: LayoutDashboard, label: "Dashboard", href: "/crm/dashboard", admin: false, module: "crm", app: "crm" },
  { icon: BarChart3, label: "Team performance", href: "/crm/team-performance", admin: true, module: "crm", app: "crm" },
  { icon: Kanban, label: "Pipeline", href: "/crm/pipeline", admin: false, module: "crm", app: "crm", group: "Sales" },
  { icon: ListChecks, label: "Tasks", href: "/crm/tasks", admin: false, module: "crm", app: "crm", group: "Sales" },
  { icon: MessageSquare, label: "WhatsApp", href: "/crm/inbox", admin: false, module: "crm", app: "crm", group: "Sales" },
  { icon: AtSign, label: "Social inbox", href: "/crm/social", admin: false, module: "crm", app: "crm", feature: "socialInbox", group: "Sales" },
  { icon: Megaphone, label: "Broadcasts", href: "/crm/broadcasts", admin: true, more: true, module: "crm", app: "crm", group: "Sales" },
  { icon: MessagesSquare, label: "Team Chat", href: "/team-chat", admin: false, more: true },
  { icon: BookUser, label: "Contacts", href: "/contacts", admin: false, more: true },
  { icon: LayoutDashboard, label: "Billing", href: "/invoicing", admin: false, module: "invoice", app: "invoice" },
  { icon: FileText, label: "Invoices", href: "/invoicing/invoices", admin: false, module: "invoice", app: "invoice" },
  { icon: Repeat, label: "Recurring", href: "/invoicing/recurring", admin: false, module: "invoice", app: "invoice" },
  { icon: Package, label: "Items", href: "/invoicing/items", admin: false, more: true, module: "invoice", app: "invoice" },
  { icon: BarChart3, label: "GST reports", href: "/invoicing/reports", admin: false, more: true, module: "invoice", app: "invoice" },
  { icon: Zap, label: "Automations", href: "/crm/automations", admin: true, module: "crm", app: "crm", group: "Setup" },
  { icon: SlidersHorizontal, label: "CRM settings", href: "/settings#fields", admin: true, module: "crm", app: "crm", group: "Setup" },
  { icon: Zap, label: "Automations", href: "/invoicing/automations", admin: true, module: "invoice", app: "invoice", group: "Setup" },
  { icon: SlidersHorizontal, label: "Billing settings", href: "/settings#invoice", admin: true, module: "invoice", app: "invoice", group: "Setup" },
  { icon: LayoutDashboard, label: "Overview", href: "/projects", admin: false, module: "projects", app: "projects" },
  { icon: FolderKanban, label: "Projects", href: "/projects/all", admin: false, module: "projects", app: "projects" },
  { icon: ListChecks, label: "My tasks", href: "/projects/tasks", admin: false, module: "projects", app: "projects" },
  { icon: SlidersHorizontal, label: "Project settings", href: "/settings#projects", admin: true, module: "projects", app: "projects", group: "Setup" },
  // Accounts, arranged like Zoho Books: Home, Banking, Sales, Purchases, Accountant, Reports, Taxes
  { icon: LayoutDashboard, label: "Home", href: "/accounts", admin: false, module: "accounts", app: "accounts", roles: ["accountant", "viewer"] },
  { icon: Landmark, label: "Banking", href: "/accounts/banking", admin: false, module: "accounts", app: "accounts", roles: ["accountant", "viewer"] },
  { icon: Users, label: "Customers", href: "/accounts/customers", admin: false, more: true, module: "accounts", app: "accounts", roles: ["accountant", "viewer"], group: "Sales" },
  { icon: HandCoins, label: "Payments received", href: "/accounts/payments-received", admin: false, more: true, module: "accounts", app: "accounts", roles: ["accountant", "viewer"], group: "Sales" },
  { icon: Truck, label: "Vendors", href: "/accounts/vendors", admin: false, more: true, module: "accounts", app: "accounts", roles: ["accountant", "viewer"], group: "Purchases" },
  { icon: ReceiptText, label: "Expenses", href: "/accounts/expenses", admin: false, module: "accounts", app: "accounts", group: "Purchases" },
  { icon: FileText, label: "Bills", href: "/accounts/bills", admin: false, more: true, module: "accounts", app: "accounts", roles: ["accountant", "viewer"], group: "Purchases" },
  { icon: Banknote, label: "Payments made", href: "/accounts/payments-made", admin: false, more: true, module: "accounts", app: "accounts", roles: ["accountant", "viewer"], group: "Purchases" },
  { icon: BookOpen, label: "Manual journals", href: "/accounts/journals", admin: false, more: true, module: "accounts", app: "accounts", roles: ["accountant", "viewer"], group: "Accountant" },
  { icon: ListTree, label: "Chart of accounts", href: "/accounts/chart", admin: false, more: true, module: "accounts", app: "accounts", roles: ["accountant", "viewer"], group: "Accountant" },
  { icon: Settings, label: "Accounts settings", href: "/accounts/settings", admin: false, more: true, module: "accounts", app: "accounts", roles: ["accountant"], group: "Accountant" },
  { icon: BarChart3, label: "Reports", href: "/accounts/reports", admin: false, module: "accounts", app: "accounts", roles: ["accountant", "viewer"], group: "" },
  { icon: Percent, label: "GST filing", href: "/accounts/tax", admin: false, more: true, module: "accounts", app: "accounts", roles: ["accountant", "viewer"], group: "Taxes" },
  { icon: Percent, label: "TDS", href: "/accounts/tds", admin: false, more: true, module: "accounts", app: "accounts", roles: ["accountant", "viewer"], group: "Taxes" },
  { icon: LayoutDashboard, label: "Overview", href: "/inventory", admin: false, module: "inventory", app: "inventory" },
  { icon: Boxes, label: "Items", href: "/inventory/items", admin: false, module: "inventory", app: "inventory", group: "Stock" },
  { icon: ArrowLeftRight, label: "Record stock", href: "/inventory/stock", admin: false, module: "inventory", app: "inventory", roles: ["manager", "staff"], group: "Stock" },
  { icon: ShoppingCart, label: "Purchases", href: "/inventory/purchases", admin: false, module: "inventory", app: "inventory", group: "Buying" },
  { icon: Factory, label: "Production", href: "/inventory/production", admin: false, module: "inventory", app: "inventory", feature: "manufacturing", group: "Stock" },
  { icon: History, label: "Stock history", href: "/inventory/history", admin: false, more: true, module: "inventory", app: "inventory", group: "Stock" },
  { icon: Truck, label: "Suppliers", href: "/inventory/suppliers", admin: false, more: true, module: "inventory", app: "inventory", group: "Buying" },
  { icon: SlidersHorizontal, label: "Inventory settings", href: "/inventory/settings", admin: false, more: true, module: "inventory", app: "inventory", roles: ["manager"], group: "Setup" },
  { icon: Settings, label: "Settings", href: "/settings", admin: true },
];

/** Industry packs' menu items go into their app's menu, after that app's main items (CRM: after Tasks). Shown only while the pack is on. */
const NAV: NavItem[] = (() => {
  const out = [...BASE_NAV];
  for (const p of PACKS) {
    const items = (p.nav ?? []).map((n): NavItem => ({ icon: n.icon, label: n.label, href: n.href, admin: !!n.admin, module: p.id, app: p.app, packRole: n.role, group: n.group, visible: n.visible }));
    const after = out.findIndex((n) => n.href === (p.app === "crm" ? "/crm/tasks" : APPS.find((a) => a.id === p.app)?.home));
    out.splice(after >= 0 ? after + 1 : out.length, 0, ...items);
  }
  return out;
})();

/** A role that only exists in a pack (Technician) sees that pack's pages and Team Chat, nothing else. */
function packRoleOk(n: NavItem, modules: string[], user: Parameters<typeof packRoleHome>[1]) {
  const r = packRoleHome(modules, user);
  return !r || n.packRole === r.role || n.href === "/team-chat";
}

/** A pack's item limited to some of its roles (a Store keeper doesn't get Production entry) */
const packItemOk = (n: NavItem, user: { role: string; appRoles?: Record<string, string | undefined> } | null | undefined) => !n.visible || !user || user.role === "admin" || n.visible(user);

/** Easy mode (an industry pack's simple screens): in that pack's app, only the items it keeps, plus its own pages. */
function easyOk(n: NavItem, modules: string[], easy: Record<string, string[]> | undefined, user: Parameters<typeof packRoleHome>[1]) {
  const p = easyFor(modules, easy, user);
  if (!p?.easy || (n.app && n.app !== p.app)) return true;
  return n.href === "/apps" || p.easy.nav.includes(n.href) || p.paths.some((x) => n.href === x || n.href.startsWith(x + "/"));
}

/** Items limited to some roles inside an app (Accounts, Inventory). Admins get the top role. */
function roleOk(n: { roles?: string[]; app?: AppId }, user: { role: string; appRoles?: { accounts?: string; inventory?: string } } | null | undefined) {
  if (!n.roles) return true;
  if (!user) return false;
  const r = n.app === "inventory"
    ? baseInvRole(user.appRoles?.inventory, user.role === "admin")
    : (user.role === "admin" ? "accountant" : user.appRoles?.accounts ?? "staff");
  return n.roles.includes(r);
}

/** Section order inside each app's menu: ungrouped items first, then these headings, "Setup" always last. Apps not listed keep their own order. */
const GROUP_ORDER: Partial<Record<AppId, string[]>> = {
  crm: ["", "Sales", "Service", "Setup"], invoice: ["", "Setup"], projects: ["", "Setup"], inventory: ["", "Plant", "Stock", "Buying", "Setup"],
};
const groupRank = (app: AppId, g: string | undefined) => {
  const order = GROUP_ORDER[app];
  if (!order) return 0;
  const i = order.indexOf(g ?? "");
  return i >= 0 ? i : order.length - 1.5; // a pack's own heading sits just before Setup
};
/** Shared pages every app has: shown in the sidebar's bottom dock, not repeated in each app's list */
export const SHARED_HREFS = ["/team-chat", "/contacts", "/settings"];

/** Nav items for the app being used, in sections; shared items (contacts, team, settings) show everywhere. */
export function navFor(app: AppId) {
  const list = NAV.filter((n) => !n.app || n.app === app);
  const home = list.filter((n) => n.href === "/apps");
  const own = list.filter((n) => n.app).map((n, i) => ({ n, i })).sort((a, b) => groupRank(app, a.n.group) - groupRank(app, b.n.group) || a.i - b.i).map((x) => x.n);
  return [...home, ...own, ...list.filter((n) => !n.app && n.href !== "/apps")];
}

/** The app the person is in. On shared pages (contacts, settings) it sticks to the last app they used. */
function useCurrentApp(pathname: string): AppId {
  const [last, setLast] = useState<AppId>("crm");
  useEffect(() => { try { const v = localStorage.getItem("suite.app"); if (APPS.some((a) => a.id === v)) setLast(v as AppId); } catch { /* ignore */ } }, []);
  const app = appOf(pathname, last);
  useEffect(() => { try { if (APPS.some((a) => pathname === a.home || a.prefixes.some((p) => pathname.startsWith(p)))) localStorage.setItem("suite.app", app); } catch { /* ignore */ } }, [app, pathname]);
  return app;
}

/** Someone who opens an app they don't have (old link, bookmark) is sent home. The API refuses them anyway. */
function useAppGuard(pathname: string, modules: string[], user: { role: string; apps?: string[] | null } | null) {
  const router = useRouter();
  useEffect(() => {
    if (!user) return;
    const a = APPS.find((x) => x.prefixes.some((p) => pathname === p || pathname.startsWith(p + "/")));
    if (a && (!modules.includes(a.module) || !userHasApp(user, a.module))) router.replace("/");
  }, [pathname, modules, user, router]);
}

function AppSwitcher({ app, modules, collapsed }: { app: AppId; modules: string[]; collapsed: boolean }) {
  const [open, setOpen] = useState(false);
  const { user } = useCurrentUser();
  const apps = appsForUser(modules, user);
  const cur = APPS.find((a) => a.id === app) ?? APPS[0];
  if (apps.length < 2) return null;
  return (
    <div className="relative px-3 pt-3">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" title={collapsed ? cur.name : "Switch app"}
        className={`w-full h-9 flex items-center ${collapsed ? "justify-center" : "gap-2 px-2.5"} rounded-lg border text-sm hover:bg-accent/70`}>
        <LayoutGrid className="w-4 h-4 shrink-0" />
        {!collapsed && <><span className="font-medium truncate mr-auto">{cur.short === "CRM" ? "CRM" : cur.short}</span><ChevronsUpDown className="w-3.5 h-3.5 text-muted-foreground" /></>}
      </button>
      {open && (
        <div role="menu" className="absolute z-30 left-3 top-[calc(100%+4px)] w-60 rounded-xl border bg-popover text-popover-foreground shadow-lg p-1">
          {apps.map((a) => (
            <Link key={a.id} role="menuitem" href={a.home} onClick={() => setOpen(false)}
              className={`block rounded-lg px-3 py-2 hover:bg-accent ${a.id === app ? "bg-accent/60" : ""}`}>
              <span className="block text-sm font-medium">{a.name}</span><span className="block text-xs text-muted-foreground">{a.tagline}</span>
            </Link>
          ))}
          <Link role="menuitem" href="/apps" onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent border-t mt-1">All apps</Link>
        </div>
      )}
    </div>
  );
}

export function Sidebar() {
  useApplyWords();
  const pathname = usePathname();
  const [notifState, setNotifState] = useState<"default" | "granted" | "denied" | "unsupported">("default");
  const { brandName, brandColor, logoUrl, vapidPublicKey, whatsappEnabled, modules, loaded, easy, features } = usePublicConfig();
  const { user, isAdmin } = useCurrentUser();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [menuOpen]);
  // Ctrl/⌘+, opens Settings with its search box ready (admins; on the Settings page itself the page handles it)
  useEffect(() => {
    if (!isAdmin) return;
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === "," && !window.location.pathname.startsWith("/settings")) { e.preventDefault(); window.location.assign("/settings#search"); } };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [isAdmin]);
  const notifs = useNotifications();
  const [bellOpen, setBellOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  useEffect(() => { setPending(null); }, [pathname]);

  const app = useCurrentApp(pathname);
  useAppGuard(pathname, modules, loaded ? user : null);
  const chatAvailable = appsForUser(modules, user).length > 0;
  const multiApp = appsForUser(modules, user).length > 1;
  const allItems = navFor(app).filter((n) => packRoleOk(n, modules, user as never) && packItemOk(n, user as never) && easyOk(n, modules, easy, user as never) && (n.href !== "/apps" || multiApp) && (n.href !== "/team-chat" || chatAvailable) && moduleOn(modules, n.module) && (!n.app || userHasApp(user, n.module ?? "")) && roleOk(n, user) && (!n.feature || !!features?.[n.feature]) && (!n.admin || isAdmin) && (!n.href.startsWith("/crm/inbox") && n.href !== "/crm/broadcasts" || whatsappEnabled));
  const navItems = [...allItems.filter((n) => !SHARED_HREFS.includes(n.href)), ...allItems.filter((n) => n.href === "/team-chat" || n.href === "/contacts").map((n) => ({ ...n, group: "Workspace" }))];
  const settingsItem = allItems.find((n) => n.href === "/settings");
  const isOn = (href: string) => (href === "/invoicing" || href === "/projects" || href === "/accounts" || href === "/inventory" || href === "/inventory/plant" ? pathname === href : pathname.startsWith(href)) || (href === "/crm/pipeline" && pathname.startsWith("/crm/leads")) || (href === "/projects/all" && pathname.startsWith("/projects/p/"));
  const pendingIdx = pending ? navItems.findIndex((n) => n.href === pending) : -1;
  const activeIdx = pendingIdx >= 0 ? pendingIdx : navItems.findIndex((n) => isOn(n.href));
  // Section headings (Sales, Purchases…) sit between items when the sidebar is open; the highlight skips over them
  const heading = (i: number) => !collapsed && navItems[i].group !== undefined && navItems[i].group !== "" && navItems[i].group !== navItems[i - 1]?.group ? navItems[i].group : null;
  const tops = navItems.reduce<number[]>((acc, _, i) => { const prev = i ? acc[i - 1] + 40 : 0; acc.push(prev + (heading(i) ? 26 : 0)); return acc; }, []);

  // "on" means this device really has a push subscription, not just that the browser permission was granted
  const refreshPush = useCallback(async () => {
    const { state } = await getPushState();
    setNotifState(state === "on" ? "granted" : state === "off" ? "default" : state);
  }, []);
  useEffect(() => { refreshPush(); }, [refreshPush]);

  async function enableNotifications() {
    const r = await enablePush(vapidPublicKey ?? "");
    await refreshPush();
    celebrate(r.ok ? "Notifications are on for this device" : r.error, false);
  }

  // Browser tab: the menu item this page belongs to (longest matching link), and its app
  const tabPage = pathname.startsWith("/crm/leads") ? "Lead"
    : NAV.filter((n) => pathname === n.href || pathname.startsWith(n.href + "/")).sort((a, b) => b.href.length - a.href.length)[0]?.label ?? "";
  const tabApp = APPS.find((a) => a.id === app && a.prefixes.some((p) => pathname === p || pathname.startsWith(p + "/")))?.short;
  return (
    <>
    <BusyShortcuts />
    <TabTitle page={tabPage} app={tabApp} brand={brandName} unread={notifs.unread} icon={logoUrl} />
    <MobileNav notifs={notifs} pathname={pathname} isAdmin={isAdmin} user={user} brandColor={brandColor} brandName={brandName} whatsappEnabled={whatsappEnabled}
      notifState={notifState} enableNotifications={enableNotifications} />
    <aside className={`sidebar-navy hidden md:flex ${collapsed ? "w-16" : "w-56"} shrink-0 border-r flex-col h-full transition-[width] duration-200`}>
      <div className={`border-b ${collapsed ? "p-3" : "p-4"}`}>
        <div className={`flex items-center gap-2 ${collapsed ? "flex-col" : ""}`}>
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center overflow-hidden shrink-0"
            style={{ backgroundColor: logoUrl ? "transparent" : brandColor }}
            title={collapsed ? brandName : undefined}
          >
            {logoUrl ? (
              <img src={logoUrl} alt={brandName} className="w-full h-full object-contain" />
            ) : (
              <span className="text-white text-xs font-bold">{brandName[0]?.toUpperCase()}</span>
            )}
          </div>
          {!collapsed && <span className="font-semibold text-sm mr-auto truncate">{brandName}</span>}
          <BellButton unread={notifs.unread} onClick={() => setBellOpen((o) => !o)} />
          <button onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground">
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>
        {bellOpen && <NotificationPanel {...notifs} onClose={() => setBellOpen(false)} />}
      </div>

      <AppSwitcher app={app} modules={modules} collapsed={collapsed} />
      <nav className="flex-1 p-3 overflow-y-auto">
        {/* Items are a fixed 36px + 4px gap, so one highlight can glide between them */}
        <div className="relative">
          {activeIdx >= 0 && (
            <span
              aria-hidden
              className="absolute left-0 right-0 top-0 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ transform: `translateY(${tops[activeIdx] ?? activeIdx * 40}px)` }}
            />
          )}
          {navItems.map(({ icon: Icon, label, href }, idx) => {
            const on = activeIdx === idx;
            const h = heading(idx);
            const unread = href === "/team-chat" ? notifs.badges["team-chat"] ?? 0 : href === "/crm/inbox" ? notifs.badges["message"] ?? 0 : 0;
            return (
              <div key={label}>
              {h && <p className="h-[26px] pt-2 px-3 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/70">{h}</p>}
              <Link
                key={label}
                href={href}
                onClick={() => setPending(href)}
                aria-current={on ? "page" : undefined}
                title={collapsed ? label : undefined}
                aria-label={label}
                className={`group relative w-full h-9 mb-1 flex items-center ${collapsed ? "justify-center" : "gap-3 px-3"} rounded-lg text-sm transition-all duration-200 active:scale-[0.98] ${
                  on
                    ? "text-indigo-700 dark:text-indigo-300 font-medium"
                    : "text-muted-foreground hover:bg-accent/70 hover:text-foreground"
                }`}
              >
                <span className="relative">
                  <Icon className={`w-4 h-4 transition-transform duration-200 group-hover:scale-110 ${pending === href ? "animate-pulse" : ""}`} />
                  {collapsed && unread > 0 && <span className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-green-500 ring-2 ring-background" />}
                </span>
                {!collapsed && <span className="transition-transform duration-200 group-hover:translate-x-0.5">{label}</span>}
                {!collapsed && unread > 0 && (
                  <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-green-500 text-white text-[11px] font-semibold flex items-center justify-center">{unread > 99 ? "99+" : unread}</span>
                )}
              </Link>
              </div>
            );
          })}
        </div>

        {!collapsed && <UpdateNotice className="mb-2" />}
      </nav>

      <div className="p-3 border-t relative">
        {menuOpen && (
          <>
          <div className="fixed inset-0 z-10" aria-hidden onClick={() => setMenuOpen(false)} />
          <div role="menu" aria-label="Your account"
            className={`pop-in origin-bottom absolute bottom-full left-3 mb-2 ${collapsed ? "w-64" : "right-3"} rounded-xl border bg-popover text-popover-foreground shadow-xl text-sm z-20 overflow-hidden`}>
            {/* Who's signed in */}
            <div className="flex items-center gap-3 px-3 py-3 border-b">
              <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-white text-sm font-semibold" style={{ backgroundColor: brandColor }}>{(user?.name?.[0] || "?").toUpperCase()}</div>
              <div className="min-w-0">
                <p className="font-medium truncate">{user?.name}</p>
                <p className="text-xs text-muted-foreground truncate">{(user as { email?: string } | null)?.email}</p>
              </div>
              <span className="ml-auto shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium capitalize text-muted-foreground">{user?.role}</span>
            </div>
            <div className="p-1">
              <MenuLink href="/account" icon={UserRound} label="My account" onClick={() => setMenuOpen(false)} />
              <MenuLink href="/account#email-alerts" icon={Mail} label="Email alerts" onClick={() => setMenuOpen(false)} />
              <MenuLink href="/account#password" icon={KeyRound} label="Password & sign-in" onClick={() => setMenuOpen(false)} />
              {isAdmin && <MenuLink href="/settings" icon={Settings} label="Settings" onClick={() => setMenuOpen(false)} />}
            </div>
            <div className="border-t p-1">
              {notifState !== "unsupported" && (
                <button role="menuitem" disabled={notifState !== "default"} onClick={() => { setMenuOpen(false); void enableNotifications(); }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-accent disabled:hover:bg-transparent disabled:cursor-default text-left">
                  {notifState === "granted" ? <BellRing className="w-4 h-4 text-green-600 dark:text-green-400" /> : notifState === "denied" ? <BellOff className="w-4 h-4 text-muted-foreground" /> : <BellPlus className="w-4 h-4" />}
                  <span className="flex-1">Notifications<span className="block text-[11px] text-muted-foreground">{notifState === "granted" ? "On for this device" : notifState === "denied" ? "Blocked: allow them in browser settings" : "Off on this device: tap to turn on"}</span></span>
                  {notifState === "default" && <span className="w-2 h-2 rounded-full bg-amber-500" />}
                </button>
              )}
              <div className="flex items-center gap-2.5 px-2.5 py-1.5">
                <span className="text-muted-foreground text-xs mr-auto">Appearance</span>
                <ThemeToggle compact />
              </div>
            </div>
            <div className="border-t p-1">
              <button role="menuitem" onClick={logout} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-red-500/10 text-red-600 dark:text-red-400">
                <LogOut className="w-4 h-4" /> Sign out
              </button>
            </div>
          </div>
          </>
        )}
        <div className={`flex ${collapsed ? "flex-col" : ""} items-center gap-1`}>
        <button
          onClick={() => setMenuOpen((o) => !o)}
          className={`relative ${collapsed ? "" : "flex-1 min-w-0"} flex items-center ${collapsed ? "justify-center p-1" : "gap-2 px-2"} py-2 rounded-lg hover:bg-accent text-sm`}
          title={collapsed ? user?.name : undefined}
        >
          <div
            className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
            style={{ backgroundColor: brandColor }}
          >
            <span className="text-white text-xs font-medium">{user ? (user.name?.[0] || "?").toUpperCase() : ""}</span>
          </div>
          {notifState === "default" && <span className="absolute top-1.5 left-7 w-2.5 h-2.5 rounded-full bg-amber-500" title="Notifications are off on this device" />}
          {collapsed ? null : user ? (
            <div className="flex-1 min-w-0 text-left fade-in-fast">
              <div className="text-sm truncate">{user.name}</div>
              <div className="text-[11px] text-muted-foreground capitalize">{user.role}</div>
            </div>
          ) : (
            <div className="flex-1 space-y-1.5"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-2.5 w-12" /></div>
          )}
        </button>
          {settingsItem && (
            <Link href="/settings" onClick={() => setPending("/settings")} aria-label="Settings" title="Settings" aria-current={pathname.startsWith("/settings") ? "page" : undefined}
              className={`h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg transition-colors ${pathname.startsWith("/settings") ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
              <Settings className="w-4 h-4" />
            </Link>
          )}
        </div>
      </div>
    </aside>
    </>
  );
}

type NotifState = "default" | "granted" | "denied" | "unsupported";

function MenuLink({ href, icon: Icon, label, onClick }: { href: string; icon: typeof Mail; label: string; onClick: () => void }) {
  return <Link role="menuitem" href={href} onClick={onClick} className="flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-accent"><Icon className="w-4 h-4 text-muted-foreground" /> {label}</Link>;
}

/** Phone navigation: bottom tab bar + a "More" sheet. Hidden from md up, where the sidebar takes over. */
function MobileNav({
  notifs, pathname, isAdmin, user, brandColor, brandName, whatsappEnabled, notifState, enableNotifications,
}: {
  notifs: ReturnType<typeof useNotifications>; pathname: string; isAdmin: boolean; user: { name?: string; role?: string } | null | undefined;
  brandColor: string; brandName: string; whatsappEnabled: boolean; notifState: NotifState; enableNotifications: () => void;
}) {
  const { modules, easy, mobileMenu, features } = usePublicConfig();
  const [portal, setPortal] = useState<HTMLElement | null>(null);
  useEffect(() => { setPortal(document.body); }, []);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => { setOpen(false); setClosing(false); setPending(null); }, [pathname]);

  function closeSheet() {
    setClosing(true);
    setTimeout(() => { setOpen(false); setClosing(false); }, 180);
  }
  function tap(href?: string) {
    try { navigator.vibrate?.(8); } catch { /* not supported */ }
    if (href) setPending(href);
  }

  const app = useCurrentApp(pathname);
  const { user: me } = useCurrentUser();
  const myApps = appsForUser(modules, me);
  const appNav = navFor(app).filter((n) => packRoleOk(n, modules, me as never) && packItemOk(n, me as never) && easyOk(n, modules, easy, me as never) && (n.href !== "/apps" || myApps.length > 1) && (n.href !== "/team-chat" || myApps.length > 0) && (!n.app || userHasApp(me, n.module ?? "")) && roleOk(n, me) && (!n.feature || !!features?.[n.feature]));
  // The bottom bar and More list: the business's own arrangement (Settings → Mobile menu), or the built-in one
  const usable = appNav.filter((n) => moduleOn(modules, n.module) && (!n.admin || isAdmin) && (!n.href.startsWith("/crm/inbox") && n.href !== "/crm/broadcasts" || whatsappEnabled));
  const packBar = packMobileBar(modules, app);
  const saved = mobileMenu?.[app] ?? (packBar ? { bar: packBar, more: [], hidden: [] } : undefined);
  const { bar: tabs, more: moreItems } = arrange(usable, saved, mobileMenu?.[app] || !packBar ? (n) => !n.admin && !n.more : () => false);
  const isActive = (href: string) => (href === "/invoicing" || href === "/projects" || href === "/accounts" || href === "/inventory" || href === "/inventory/plant" ? pathname === href : pathname.startsWith(href)) || (href === "/crm/pipeline" && pathname.startsWith("/crm/leads")) || (href === "/projects/all" && pathname.startsWith("/projects/p/"));
  const moreActive = moreItems.some((n) => pathname.startsWith(n.href)) || pathname === "/account" || pathname.startsWith("/account/");

  // The highlight follows the finger straight away; it doesn't wait for the page to load
  const pendingIdx = pending ? tabs.findIndex((t) => t.href === pending) : -1;
  const activeIdx = open && !closing ? tabs.length : pendingIdx >= 0 ? pendingIdx : tabs.findIndex((t) => isActive(t.href)) >= 0 ? tabs.findIndex((t) => isActive(t.href)) : moreActive ? tabs.length : -1;

  if (!portal) return null;
  return createPortal(
    <div className="md:hidden">
      {bellOpen && <NotificationPanel {...notifs} onClose={() => setBellOpen(false)} />}
      {open && (
        <div className="mobile-more-open fixed inset-0 z-[34]" onClick={closeSheet}>
          <div className={`absolute inset-0 bg-black/40 transition-opacity duration-200 ${closing ? "opacity-0" : "fade-in-fast"}`} />
          <div
            role="dialog" aria-label="More"
            onClick={(e) => e.stopPropagation()}
            className={`${closing ? "translate-y-full" : "sheet-up"} mobile-more-sheet transition-transform duration-200 absolute left-0 right-0 flex flex-col overflow-hidden rounded-t-2xl border-t bg-popover text-popover-foreground shadow-2xl`}
            onKeyDown={event => { if (event.key === "Escape") closeSheet(); }}
          >
            <div className="flex shrink-0 items-center gap-3 border-b px-4 py-3">
              <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: brandColor }}>
                <span className="text-white text-sm font-medium">{(user?.name?.[0] || brandName[0] || "?").toUpperCase()}</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium truncate">{user?.name ?? "…"}</div>
                <div className="text-xs text-muted-foreground capitalize">{user?.role ?? ""}</div>
              </div>
              <BellButton unread={notifs.unread} onClick={() => { closeSheet(); setBellOpen(true); }} className="p-2" />
              <button type="button" onClick={closeSheet} className="grid size-11 place-items-center rounded-full hover:bg-muted" aria-label="Close More menu"><X className="w-4 h-4" /></button>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain p-4 space-y-1">
              {myApps.length > 1 && (
                <div className="pb-2 mb-1 border-b">
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground px-3 py-1">Apps</div>
                  {myApps.map((a) => (
                    <Link key={a.id} href={a.home} onClick={() => { tap(); closeSheet(); }} className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm hover:bg-accent ${a.id === app ? "bg-accent/60 font-medium" : ""}`}>
                      <LayoutGrid className="w-4 h-4" /> {a.name}
                    </Link>
                  ))}
                </div>
              )}
              {moreItems.map(({ icon: Icon, label, href }) => (
                <Link key={href} href={href} onClick={() => tap()} className="flex items-center gap-3 px-3 py-3 rounded-lg text-sm hover:bg-accent active:bg-accent">
                  <Icon className="w-4 h-4" /> {label}
                  {href === "/team-chat" && (notifs.badges["team-chat"] ?? 0) > 0 && <span className="ml-auto rounded-full bg-indigo-600 px-1.5 text-xs text-white">{notifs.badges["team-chat"]}</span>}
                </Link>
              ))}
              <Link href="/account" onClick={closeSheet} className="flex items-center gap-3 px-3 py-3 rounded-lg text-sm hover:bg-accent">
                <KeyRound className="w-4 h-4" /> Change password
              </Link>
              <Link href="/account" className="flex items-center gap-3 px-3 py-3 rounded-lg text-sm hover:bg-accent">
                <Mail className="w-4 h-4" /> Email alerts
              </Link>
              {notifState !== "unsupported" && notifState !== "granted" && (
                <button onClick={enableNotifications} disabled={notifState === "denied"}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-lg text-sm hover:bg-accent disabled:opacity-40">
                  <Bell className="w-4 h-4" /> {notifState === "denied" ? "Notifications blocked" : "Enable notifications"}
                </button>
              )}
              {notifState === "granted" && (
                <div className="flex items-center gap-3 px-3 py-3 text-sm text-green-600 dark:text-green-400"><Bell className="w-4 h-4" /> Notifications on</div>
              )}
              <UpdateNotice className="my-1" />
              <div className="px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Theme</div>
                <ThemeToggle />
              </div>
              <button onClick={logout} className="w-full flex items-center gap-3 px-3 py-3 rounded-lg text-sm hover:bg-accent text-red-600 dark:text-red-400">
                <LogOut className="w-4 h-4" /> Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Main"
        className="fixed bottom-0 inset-x-0 z-[35] border-t bg-background/95 backdrop-blur flex"
        style={{ height: "var(--mobile-nav-h)", paddingBottom: "var(--mobile-nav-inset)" }}
      >
        {/* Sliding indicator: glides to whichever tab is current */}
        {activeIdx >= 0 && (
          <span
            aria-hidden
            className="absolute top-0 h-0.5 rounded-b-full bg-indigo-600 dark:bg-indigo-400 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: `${100 / (tabs.length + 1)}%`, transform: `translateX(${activeIdx * 100}%)` }}
          />
        )}
        {tabs.map(({ icon: Icon, label, href }, idx) => {
          const on = activeIdx === idx;
          return (
            <Link key={href} href={href} onClick={() => tap(href)} aria-current={on ? "page" : undefined}
              className={`group flex-1 flex flex-col items-center justify-center gap-0.5 text-[11px] transition-all active:scale-90 ${on ? "text-indigo-600 dark:text-indigo-400 font-medium" : "text-muted-foreground"}`}>
              <span className={`relative px-4 py-1 rounded-full transition-all duration-300 ${on ? "bg-indigo-100 dark:bg-indigo-950 -translate-y-0.5" : "group-active:bg-muted"} ${pending === href ? "animate-pulse" : ""}`}>
                <Icon className={`w-5 h-5 transition-transform duration-300 ${on ? "scale-110" : ""}`} />
                {href === "/crm/inbox" && (notifs.badges["message"] ?? 0) > 0 && (
                  <span aria-label={`${notifs.badges["message"]} chats with new messages`} className="absolute -top-0.5 right-1.5 min-w-4 h-4 px-1 rounded-full bg-green-500 text-white text-[10px] font-semibold flex items-center justify-center ring-2 ring-background">{notifs.badges["message"] > 9 ? "9+" : notifs.badges["message"]}</span>
                )}
              </span>
              {label}
            </Link>
          );
        })}
        <button onClick={() => { tap(); open && !closing ? closeSheet() : setOpen(true); }} aria-expanded={open}
          className={`group flex-1 flex flex-col items-center justify-center gap-0.5 text-[11px] transition-all active:scale-90 ${activeIdx === tabs.length ? "text-indigo-600 dark:text-indigo-400 font-medium" : "text-muted-foreground"}`}>
          <span className={`relative px-4 py-1 rounded-full transition-all duration-300 ${activeIdx === tabs.length ? "bg-indigo-100 dark:bg-indigo-950 -translate-y-0.5" : "group-active:bg-muted"}`}>
            <Menu className={`w-5 h-5 transition-all duration-300 ${open && !closing ? "opacity-0 rotate-90 scale-50" : ""}`} />
            <X className={`w-5 h-5 absolute left-1/2 top-1 -ml-2.5 transition-all duration-300 ${open && !closing ? "" : "opacity-0 -rotate-90 scale-50"}`} />
            {notifs.unread > 0 && <span aria-label={`${notifs.unread} unread notifications`} className="absolute top-0.5 right-3 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-background" />}
          </span>
          More
        </button>
      </nav>
    </div>, portal,
  );
}
