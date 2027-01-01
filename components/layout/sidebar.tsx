"use client";

import { BusyShortcuts } from "@/components/shortcuts/shortcuts";
import Link from "next/link";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { UpdateNotice } from "@/components/settings/updates";
import { BellButton, NotificationPanel, useNotifications } from "./notification-bell";
import { BadgeIndianRupee, ClipboardList, Fingerprint, IndianRupee, Plane, UsersRound, FolderKanban, Package, BarChart3, SlidersHorizontal, LayoutGrid, ChevronsUpDown, FileText, BookUser, CalendarCheck, Zap, LayoutDashboard, Kanban, ListChecks, MessageSquare, MessagesSquare, Bell, Settings, Users, LogOut, KeyRound, Mail, Menu, X, PanelLeftClose, PanelLeftOpen, Repeat, ReceiptText, Landmark, Percent, Truck, BookOpen, ListTree, HandCoins, Banknote, Megaphone, House, Boxes, ArrowLeftRight, History, ShoppingCart, Factory, BellRing, BellPlus, BellOff, UserRound, AtSign, Plus, ChevronRight, Wrench, Inbox, Send, LayoutTemplate, Workflow, Smartphone, CalendarDays, CalendarClock, Filter, MessageCircle, UserCheck } from "lucide-react";
import { useState, useEffect, useCallback, useRef } from "react";
import { useCurrentUser, logout } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { Skeleton } from "@/components/ui/skeleton";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { useSidebarCollapsed } from "./use-sidebar-collapsed";
import { AppMark } from "@/components/brand/app-mark";
import { SuiteMark, isSuiteName } from "@/components/brand/suite-logo";
import { enablePush, getPushState } from "@/lib/push-client";
import { celebrate } from "@/lib/celebrate";
import { AiWriter } from "@/components/ui/ai-writer";
import { TabTitle } from "@/components/layout/tab-title";
import { moduleOn } from "@/lib/modules";
import { arrange } from "@/lib/mobile-menu";
import { APPS, appOf, appsForUser, userHasApp, type AppId } from "@/lib/apps";
import { useLockedApp } from "@/components/system/pwa-app";
import { useRouter } from "next/navigation";
import { baseInvRole } from "@/lib/inventory-roles";
import { useCurrentPhoneAction } from "@/components/mobile/phone-action";
import { PACKS, easyFor, packHidesOk, packMobileBar, packRoleHome, useApplyWords } from "@/components/packs/registry";

export type NavItem = { icon: typeof Zap; label: string; href: string; admin: boolean; more?: boolean; module?: string; app?: AppId; roles?: string[]; group?: string; packRole?: string; feature?: string; notAdmin?: boolean; visible?: (user: { role: string; appRoles?: Record<string, string | undefined> }) => boolean };
const BASE_NAV: NavItem[] = [
  { icon: House, label: "Home", href: "/apps", admin: false },
  { icon: CalendarCheck, label: "Today", href: "/crm/today", admin: false, module: "crm", app: "crm" },
  { icon: LayoutDashboard, label: "Dashboard", href: "/crm/dashboard", admin: false, module: "crm", app: "crm" },
  { icon: BarChart3, label: "Team performance", href: "/crm/team-performance", admin: true, module: "crm", app: "crm" },
  { icon: BadgeIndianRupee, label: "Ads", href: "/crm/paid", admin: true, more: true, module: "crm", app: "crm" },
  { icon: Kanban, label: "Pipeline", href: "/crm/pipeline", admin: false, module: "crm", app: "crm", group: "Sales" },
  { icon: ListChecks, label: "Tasks", href: "/crm/tasks", admin: false, module: "crm", app: "crm", group: "Sales" },
  { icon: MessageSquare, label: "WhatsApp", href: "/crm/inbox", admin: false, module: "crm", app: "crm", group: "Sales" },
  { icon: AtSign, label: "Social inbox", href: "/crm/social", admin: false, module: "crm", app: "crm", feature: "socialInbox", group: "Sales" },
  { icon: Megaphone, label: "Broadcasts", href: "/crm/broadcasts", admin: true, more: true, module: "crm", app: "crm", group: "Sales" },
  { icon: MessagesSquare, label: "Team Chat", href: "/team-chat", admin: false, more: true },
  { icon: BookUser, label: "Contacts", href: "/contacts", admin: false, more: true },
  { icon: LayoutDashboard, label: "Billing", href: "/invoicing", admin: false, module: "invoice", app: "invoice" },
  { icon: FileText, label: "Invoices", href: "/invoicing/invoices", admin: false, module: "invoice", app: "invoice" },
  { icon: ClipboardList, label: "Quotes", href: "/invoicing/quotes", admin: false, module: "invoice", app: "invoice" },
  { icon: Repeat, label: "Recurring", href: "/invoicing/recurring", admin: false, module: "invoice", app: "invoice" },
  { icon: Package, label: "Items", href: "/invoicing/items", admin: false, more: true, module: "invoice", app: "invoice" },
  { icon: BarChart3, label: "GST reports", href: "/invoicing/reports", admin: false, more: true, module: "invoice", app: "invoice" },
  { icon: Zap, label: "Automations", href: "/crm/automations", admin: true, module: "crm", app: "crm", group: "Setup" },
  { icon: Zap, label: "Automations", href: "/invoicing/automations", admin: true, module: "invoice", app: "invoice", group: "Setup" },
  { icon: LayoutDashboard, label: "Overview", href: "/projects", admin: false, module: "projects", app: "projects" },
  { icon: FolderKanban, label: "Projects", href: "/projects/all", admin: false, module: "projects", app: "projects" },
  { icon: ListChecks, label: "My tasks", href: "/projects/tasks", admin: false, module: "projects", app: "projects" },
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
  { icon: Settings, label: "Accounts settings", href: "/accounts/settings", admin: false, notAdmin: true, more: true, module: "accounts", app: "accounts", roles: ["accountant"], group: "Accountant" },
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
  { icon: LayoutDashboard, label: "Today", href: "/hr", admin: false, module: "hr", app: "hr", roles: ["manager"] },
  { icon: CalendarCheck, label: "Attendance", href: "/hr/attendance", admin: false, module: "hr", app: "hr", roles: ["manager"] },
  { icon: Plane, label: "Leave", href: "/hr/leave", admin: false, module: "hr", app: "hr", roles: ["manager"] },
  { icon: IndianRupee, label: "Payroll", href: "/hr/payroll", admin: false, module: "hr", app: "hr", roles: ["manager"] },
  { icon: UsersRound, label: "Staff", href: "/hr/staff", admin: false, module: "hr", app: "hr", roles: ["manager"] },
  { icon: Fingerprint, label: "My attendance", href: "/hr/me", admin: false, module: "hr", app: "hr" },
  { icon: Inbox, label: "Inbox", href: "/email", admin: false, module: "email", app: "email" },
  { icon: Send, label: "Campaigns", href: "/email/campaigns", admin: false, module: "email", app: "email", roles: ["manager"], group: "Marketing" },
  { icon: Filter, label: "Segments", href: "/email/segments", admin: false, more: true, module: "email", app: "email", roles: ["manager"], group: "Marketing" },
  { icon: UsersRound, label: "Lists", href: "/email/lists", admin: false, module: "email", app: "email", roles: ["manager"], group: "Marketing" },
  { icon: LayoutTemplate, label: "Templates", href: "/email/templates", admin: false, more: true, module: "email", app: "email", roles: ["manager"], group: "Marketing" },
  { icon: Workflow, label: "Automated emails", href: "/email/sequences", admin: false, module: "email", app: "email", roles: ["manager"], group: "Marketing" },
  { icon: AtSign, label: "Mailboxes", href: "/email/mailboxes", admin: false, more: true, module: "email", app: "email", roles: ["manager"], group: "Setup" },
  { icon: SlidersHorizontal, label: "Email settings", href: "/email/settings", admin: false, more: true, module: "email", app: "email", roles: ["manager"], group: "Setup" },
  { icon: CalendarDays, label: "Calendar", href: "/calendar", admin: false, module: "calendar", app: "calendar" },
  { icon: CalendarCheck, label: "Bookings", href: "/calendar/appointments", admin: false, module: "calendar", app: "calendar" },
  { icon: CalendarClock, label: "Booking pages", href: "/calendar/booking", admin: false, module: "calendar", app: "calendar" },
  { icon: SlidersHorizontal, label: "Calendar settings", href: "/calendar/settings", admin: false, module: "calendar", app: "calendar", group: "Setup" },
  { icon: LayoutDashboard, label: "Overview", href: "/whatsapp", admin: false, module: "whatsapp", app: "whatsapp" },
  { icon: BarChart3, label: "Analytics", href: "/whatsapp/analytics", admin: false, module: "whatsapp", app: "whatsapp" },
  { icon: Megaphone, label: "Broadcasts", href: "/whatsapp/broadcasts", admin: false, module: "whatsapp", app: "whatsapp" },
  { icon: Workflow, label: "Automated messages", href: "/whatsapp/sequences", admin: false, module: "whatsapp", app: "whatsapp" },
  { icon: Filter, label: "Segments", href: "/whatsapp/segments", admin: false, module: "whatsapp", app: "whatsapp" },
  { icon: UserCheck, label: "Opt-ins", href: "/whatsapp/opt-ins", admin: false, module: "whatsapp", app: "whatsapp" },
  { icon: LayoutTemplate, label: "Templates", href: "/whatsapp/templates", admin: false, module: "whatsapp", app: "whatsapp" },
  { icon: SlidersHorizontal, label: "WhatsApp settings", href: "/whatsapp/settings", admin: false, more: true, module: "whatsapp", app: "whatsapp", group: "Setup" },
  { icon: SlidersHorizontal, label: "HR settings", href: "/hr/settings", admin: false, notAdmin: true, more: true, module: "hr", app: "hr", roles: ["manager"], group: "Setup" },
  { icon: SlidersHorizontal, label: "Inventory settings", href: "/inventory/settings", admin: false, notAdmin: true, more: true, module: "inventory", app: "inventory", roles: ["manager"], group: "Setup" },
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
function roleOk(n: { roles?: string[]; app?: AppId }, user: { role: string; appRoles?: { accounts?: string; inventory?: string; hr?: string; email?: string; calendar?: string } } | null | undefined) {
  if (!n.roles) return true;
  if (!user) return false;
  const r = n.app === "hr" ? (user.role === "admin" || user.appRoles?.hr === "manager" ? "manager" : "member")
    : n.app === "email" ? (user.role === "admin" || user.appRoles?.email === "manager" ? "manager" : "member")
    : n.app === "calendar" ? (user.role === "admin" || user.appRoles?.calendar === "manager" ? "manager" : "member")
    : n.app === "inventory"
    ? baseInvRole(user.appRoles?.inventory, user.role === "admin")
    : (user.role === "admin" ? "accountant" : user.appRoles?.accounts ?? "staff");
  return n.roles.includes(r);
}

/** Section order inside each app's menu: ungrouped items first, then these headings, "Setup" always last. Apps not listed keep their own order. */
const GROUP_ORDER: Partial<Record<AppId, string[]>> = {
  crm: ["", "Sales", "Service", "Setup"], invoice: ["", "Setup"], email: ["", "Marketing", "Setup"], projects: ["", "Setup"], inventory: ["", "Plant", "Stock", "Buying", "Setup"],
};
const groupRank = (app: AppId, g: string | undefined) => {
  const order = GROUP_ORDER[app];
  if (!order) return 0;
  const i = order.indexOf(g ?? "");
  return i >= 0 ? i : order.length - 1.5; // a pack's own heading sits just before Setup
};
/** Admins have one Settings (the hub); from inside an app it opens on that app's section. Accountants and inventory managers who aren't admins keep their app's own settings page (notAdmin items). */
const SETTINGS_TAB: Partial<Record<AppId, string>> = { crm: "fields", invoice: "invoice", projects: "projects", inventory: "inventory", accounts: "accounts", hr: "hr" };
function settingsHref(app: AppId, pathname: string) {
  const a = APPS.find((x) => x.id === app);
  const inside = !!a && (pathname === a.home || a.prefixes.some((p) => pathname === p || pathname.startsWith(p + "/")));
  return inside && SETTINGS_TAB[app] ? `/settings#${SETTINGS_TAB[app]}` : "/settings";
}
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
  const locked = useLockedApp();
  const [last, setLast] = useState<AppId>("crm");
  useEffect(() => { try { const v = localStorage.getItem("suite.app"); if (APPS.some((a) => a.id === v)) setLast(v as AppId); } catch { /* ignore */ } }, []);
  // An app installed on its own keeps its own menu on shared pages too
  const app = appOf(pathname, locked ?? last);
  useEffect(() => { if (locked) return; try { if (APPS.some((a) => pathname === a.home || a.prefixes.some((p) => pathname.startsWith(p)))) localStorage.setItem("suite.app", app); } catch { /* ignore */ } }, [app, pathname, locked]);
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
  const locked = useLockedApp();
  const { user } = useCurrentUser();
  const apps = appsForUser(modules, user);
  const cur = APPS.find((a) => a.id === app) ?? APPS[0];
  if (apps.length < 2 || locked) return null;
  return (
    <div className="relative px-3 pt-3">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" title={collapsed ? cur.name : "Switch app"}
        className={`w-full h-9 flex items-center ${collapsed ? "justify-center" : "gap-2 px-2.5"} rounded-lg border text-sm hover:bg-accent/70`}>
        <AppMark id={cur.id} className="size-6 rounded-md" />
        {!collapsed && <><span className="font-medium truncate mr-auto">{cur.short === "CRM" ? "CRM" : cur.short}</span><ChevronsUpDown className="w-3.5 h-3.5 text-muted-foreground" /></>}
      </button>
      {open && (
        <div role="menu" className="absolute z-30 left-3 top-[calc(100%+4px)] w-60 rounded-xl border bg-popover text-popover-foreground shadow-lg p-1">
          {apps.map((a) => (
            <Link key={a.id} role="menuitem" href={a.home} onClick={() => setOpen(false)}
              className={`flex items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-accent ${a.id === app ? "bg-accent/60" : ""}`}>
              <AppMark id={a.id} />
              <span className="min-w-0"><span className="block text-sm font-medium">{a.name}</span><span className="block text-xs text-muted-foreground">{a.tagline}</span></span>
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
  const { brandName, brandColor, logoUrl, vapidPublicKey, whatsappEnabled, modules, loaded, easy, features, plantSimple, ai } = usePublicConfig();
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
  const locked = useLockedApp();
  const multiApp = appsForUser(modules, user).length > 1 && !locked;
  const allItems = navFor(app).filter((n) => packRoleOk(n, modules, user as never) && packItemOk(n, user as never) && packHidesOk(n.href, modules, user as never, !!plantSimple) && easyOk(n, modules, easy, user as never) && (n.href !== "/apps" || multiApp) && (n.href !== "/team-chat" || chatAvailable) && moduleOn(modules, n.module) && (!n.app || userHasApp(user, n.module ?? "")) && roleOk(n, user) && (!n.feature || !!features?.[n.feature]) && (!n.admin || isAdmin) && (!n.notAdmin || !isAdmin) && (!n.href.startsWith("/crm/inbox") && n.href !== "/crm/broadcasts" || whatsappEnabled) && (n.href !== "/crm/broadcasts" || !appsForUser(modules, user as never).some((a) => a.id === "whatsapp")));
  const navItems = [...allItems.filter((n) => !SHARED_HREFS.includes(n.href)), ...allItems.filter((n) => n.href === "/team-chat" || n.href === "/contacts").map((n) => ({ ...n, group: "Workspace" }))];
  const settingsItem = allItems.find((n) => n.href === "/settings");
  const isOn = (href: string) => (href === "/invoicing" || href === "/projects" || href === "/accounts" || href === "/inventory" || href === "/email" || href === "/calendar" || href === "/whatsapp" || href === "/inventory/plant" ? pathname === href : pathname.startsWith(href)) || (href === "/crm/pipeline" && pathname.startsWith("/crm/leads")) || (href === "/projects/all" && pathname.startsWith("/projects/p/"));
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
    {ai && <AiWriter />}
    <TabTitle page={tabPage} app={tabApp} brand={brandName} unread={notifs.unread} icon={logoUrl} />
    <MobileNav notifs={notifs} pathname={pathname} isAdmin={isAdmin} user={user} brandColor={brandColor} brandName={brandName} whatsappEnabled={whatsappEnabled}
      notifState={notifState} enableNotifications={enableNotifications} />
    <aside className={`sidebar-navy hidden md:flex ${collapsed ? "w-16" : "w-56"} shrink-0 border-r flex-col h-full transition-[width] duration-200`}>
      <div className={`border-b ${collapsed ? "p-3" : "p-4"}`}>
        <div className={`flex items-center gap-2 ${collapsed ? "flex-col" : ""}`}>
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center overflow-hidden shrink-0"
            style={{ backgroundColor: logoUrl || isSuiteName(brandName) ? "transparent" : brandColor }}
            title={collapsed ? brandName : undefined}
          >
            {logoUrl ? (
              <img src={logoUrl} alt={brandName} className="w-full h-full object-contain" />
            ) : isSuiteName(brandName) ? (
              <SuiteMark dark className="w-full h-full" />
            ) : (
              <span className="text-white text-xs font-bold">{brandName[0]?.toUpperCase()}</span>
            )}
          </div>
          {!collapsed && <span className="font-semibold text-sm mr-auto truncate">{locked ? APPS.find((a) => a.id === locked)?.name ?? brandName : brandName}</span>}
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
            const unread = href === "/team-chat" ? notifs.badges["team-chat"] ?? 0 : href === "/crm/inbox" ? notifs.badges["message"] ?? 0 : href === "/crm/social" ? notifs.badges["social"] ?? 0 : href === "/crm/tasks" ? notifs.badges["tasks"] ?? 0 : 0;
            const dot = href === "/crm/tasks" ? "bg-red-500" : "bg-green-500";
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
                  {collapsed && unread > 0 && <span className={`absolute -top-1 -right-1.5 w-2 h-2 rounded-full ${dot} ring-2 ring-background`} />}
                </span>
                {!collapsed && <span className="transition-transform duration-200 group-hover:translate-x-0.5">{label}</span>}
                {!collapsed && unread > 0 && (
                  <span title={href === "/crm/tasks" ? "Due today or overdue" : undefined} className={`ml-auto min-w-5 h-5 px-1.5 rounded-full ${dot} text-white text-[11px] font-semibold flex items-center justify-center`}>{unread > 99 ? "99+" : unread}</span>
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
              <MenuLink href="/account#apps" icon={Smartphone} label="Install apps" onClick={() => setMenuOpen(false)} />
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
            <Link href={settingsHref(app, pathname)} onClick={() => setPending("/settings")} aria-label="Settings" title="Settings" aria-current={pathname.startsWith("/settings") ? "page" : undefined}
              className={`h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg transition-colors ${pathname.startsWith("/settings") ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
              <Settings className="w-4 h-4" />
            </Link>
          )}
        </div>
        <div title="DBS Easy Business Suite" className={`mt-1 flex items-center ${collapsed ? "justify-center" : "gap-2 px-2"} py-1.5 text-[11px] text-muted-foreground`}>
          <SuiteMark dark className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="truncate">Powered by <span className="font-semibold text-foreground/80">DBS Easy</span></span>}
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


/** The pages each app puts in the phone's bar when nobody has arranged it (Settings → Mobile menu) */
export const PHONE_BAR: Partial<Record<AppId, string[]>> = {
  crm: ["/crm/today", "/crm/pipeline", "/crm/inbox", "/crm/tasks"],
  invoice: ["/invoicing", "/invoicing/invoices", "/invoicing/quotes", "/invoicing/recurring"],
  projects: ["/projects", "/projects/all", "/projects/tasks"],
  accounts: ["/accounts", "/accounts/expenses", "/accounts/banking", "/accounts/reports"],
  inventory: ["/inventory", "/inventory/items", "/inventory/stock", "/inventory/purchases"],
  hr: ["/hr", "/hr/attendance", "/hr/payroll", "/hr/staff"],
  email: ["/email", "/email/campaigns", "/email/sequences", "/email/lists"],
  calendar: ["/calendar", "/calendar/appointments", "/calendar/booking", "/calendar/settings"],
  whatsapp: ["/whatsapp", "/whatsapp/broadcasts", "/whatsapp/sequences", "/whatsapp/opt-ins"],
};
/** Short labels for the phone's bar, where space is tight */
const PHONE_LABEL: Record<string, string> = { "/whatsapp/sequences": "Automated", "/crm/inbox": "Inbox", "/crm/repair": "Repairs", "/invoicing": "Overview", "/invoicing/quotes": "Quotes", "/inventory/stock": "Stock", "/inventory/plant": "Plant", "/inventory/plant/production": "Production", "/inventory/plant/inward": "Inward", "/inventory/plant/dispatch": "Dispatch", "/projects/all": "Projects", "/accounts": "Overview", "/hr": "Today", "/hr/me": "Me", "/email": "Inbox", "/email/sequences": "Automated", "/calendar/booking": "Pages", "/calendar/settings": "Settings" };

const APP_TILE: Record<AppId, { icon: typeof Mail; tone: string }> = {
  crm: { icon: Kanban, tone: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" },
  invoice: { icon: FileText, tone: "bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300" },
  projects: { icon: FolderKanban, tone: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  accounts: { icon: Landmark, tone: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" },
  inventory: { icon: Boxes, tone: "bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300" },
  hr: { icon: UsersRound, tone: "bg-pink-100 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300" },
  email: { icon: Mail, tone: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" },
  calendar: { icon: CalendarDays, tone: "bg-cyan-100 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300" },
  whatsapp: { icon: MessageCircle, tone: "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300" },
};

/** What each page is for, and where it sits in the phone's More sheet, so nothing there needs guessing */
const MORE_GROUPS = ["Daily work", "Reach customers", "Plant", "Stock", "Buying", "Money in", "Money out", "Reports", "Tax", "Setup"] as const;
type MoreGroup = (typeof MORE_GROUPS)[number];
const MORE_INFO: Record<string, { group: MoreGroup; desc: string }> = {
  "/crm/today": { group: "Daily work", desc: "What needs you today" },
  "/crm/pipeline": { group: "Daily work", desc: "Every customer, stage by stage" },
  "/crm/repair": { group: "Daily work", desc: "Devices in for repair" },
  "/crm/inbox": { group: "Daily work", desc: "WhatsApp chats" },
  "/crm/social": { group: "Daily work", desc: "Instagram and Facebook messages" },
  "/crm/tasks": { group: "Daily work", desc: "Follow-ups and to-dos" },
  "/contacts": { group: "Daily work", desc: "People and companies" },
  "/crm/broadcasts": { group: "Reach customers", desc: "One WhatsApp message to many" },
  "/crm/automations": { group: "Setup", desc: "Routine work that runs itself" },
  "/crm/dashboard": { group: "Reports", desc: "Leads, wins and revenue" },
  "/crm/paid": { group: "Reports", desc: "What each lead costs you" },
  "/crm/team-performance": { group: "Reports", desc: "Reply speed and follow-ups by person" },
  // Billing
  "/invoicing/items": { group: "Daily work", desc: "Products and services with prices" },
  "/invoicing/reports": { group: "Reports", desc: "GSTR-1 and sales register" },
  "/invoicing/automations": { group: "Setup", desc: "Reminders that send themselves" },
  "/invoicing/settings": { group: "Setup", desc: "Business details, numbering, templates" },
  // Projects
  "/projects/reports": { group: "Reports", desc: "Progress reports to share with clients" },
  "/projects/settings": { group: "Setup", desc: "Templates and project types" },
  // Accounts
  "/accounts/customers": { group: "Money in", desc: "Who owes you" },
  "/accounts/payments-received": { group: "Money in", desc: "Money customers paid" },
  "/accounts/vendors": { group: "Money out", desc: "Who you buy from" },
  "/accounts/bills": { group: "Money out", desc: "Supplier bills to pay" },
  "/accounts/payments-made": { group: "Money out", desc: "Money you paid out" },
  "/accounts/journals": { group: "Setup", desc: "Adjustments by your accountant" },
  "/accounts/chart": { group: "Setup", desc: "Your list of accounts" },
  "/accounts/settings": { group: "Setup", desc: "Year, opening balances, preferences" },
  "/accounts/tax": { group: "Tax", desc: "GSTR-3B and returns" },
  "/accounts/tds": { group: "Tax", desc: "Tax deducted at source" },
  // Inventory
  "/inventory/items": { group: "Stock", desc: "Everything you stock, with quantities" },
  "/inventory/stock": { group: "Stock", desc: "Stock in, out, transfer or count" },
  "/inventory/history": { group: "Stock", desc: "Every stock movement" },
  "/inventory/production": { group: "Stock", desc: "Make goods from materials" },
  "/inventory/purchases": { group: "Buying", desc: "Purchase orders and receiving" },
  "/inventory/suppliers": { group: "Buying", desc: "Who you buy from" },
  "/inventory/settings": { group: "Setup", desc: "Locations, units, categories" },
  "/inventory/plant": { group: "Plant", desc: "Today's output and orders" },
  "/inventory/plant/orders": { group: "Plant", desc: "Customer orders to make and send" },
  "/inventory/plant/inward": { group: "Plant", desc: "Material received" },
  "/inventory/plant/production": { group: "Plant", desc: "Bottles filled and boxes packed" },
  "/inventory/plant/dispatch": { group: "Plant", desc: "Boxes sent out" },
  "/inventory/plant/reports": { group: "Reports", desc: "Output, wastage and stock" },
  "/inventory/plant/setup": { group: "Setup", desc: "Plants, products and packing" },
  // HR
  "/hr/leave": { group: "Daily work", desc: "Requests to approve and who's away" },
  "/hr/me": { group: "Daily work", desc: "Your punches, leave and payslips" },
  "/hr/settings": { group: "Setup", desc: "Shifts, leave, holidays, PF/ESI and workplaces" },
  // Calendar
  "/calendar/appointments": { group: "Reach customers", desc: "Who booked, who came and who didn't" },
  "/calendar/booking": { group: "Reach customers", desc: "Links customers use to book a meeting" },
  "/calendar/settings": { group: "Setup", desc: "Working hours and calendar feed" },
  "/whatsapp/analytics": { group: "Reach customers", desc: "Trends, templates, audiences and cost per lead" },
  "/whatsapp/segments": { group: "Reach customers", desc: "Groups of contacts that keep themselves up to date" },
  "/whatsapp/templates": { group: "Reach customers", desc: "Messages Meta has approved" },
  "/whatsapp/settings": { group: "Setup", desc: "Quiet hours, weekly limit and message prices" },
};
const GROUP_TONE: Record<MoreGroup, string> = {
  "Daily work": "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
  "Reach customers": "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300",
  Plant: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300",
  Stock: "bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300",
  Buying: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  "Money in": "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  "Money out": "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  Reports: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  Tax: "bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
  Setup: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200",
};

/**
 * Phone navigation:
 *  - bottom bar: the app's four main pages + More (everything else: create, other pages, switch app, alerts, me)
 *  - swipe left or right anywhere on a page to go to the next or previous page in the bar
 *  - a round + floats above the bar to create anything
 * Hidden from md up, where the sidebar takes over.
 */
function MobileNav({
  notifs, pathname, isAdmin, user, brandName, whatsappEnabled, notifState, enableNotifications,
}: {
  notifs: ReturnType<typeof useNotifications>; pathname: string; isAdmin: boolean; user: { name?: string; role?: string } | null | undefined;
  brandColor: string; brandName: string; whatsappEnabled: boolean; notifState: NotifState; enableNotifications: () => void;
}) {
  const { modules, easy, mobileMenu, features, plantSimple } = usePublicConfig();
  const router = useRouter();
  const [portal, setPortal] = useState<HTMLElement | null>(null);
  useEffect(() => { setPortal(document.body); }, []);
  const [sheet, setSheet] = useState<"" | "more" | "create">("");
  const [closing, setClosing] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => { setSheet(""); setClosing(false); setPending(null); setBellOpen(false); }, [pathname]);

  function closeSheet() {
    setClosing(true);
    setTimeout(() => { setSheet(""); setClosing(false); }, 180);
  }
  function toggle(which: "more" | "create") {
    tap();
    if (sheet === which && !closing) closeSheet(); else { setClosing(false); setSheet(which); }
  }
  function tap(href?: string) {
    try { navigator.vibrate?.(8); } catch { /* not supported */ }
    if (href) setPending(href);
  }

  const app = useCurrentApp(pathname);
  const { user: me } = useCurrentUser();
  const lockedApp = useLockedApp();
  // Installed as one app: no app switching inside it
  const myApps = appsForUser(modules, me).filter((a) => !lockedApp || a.id === lockedApp);
  const appNav = navFor(app).filter((n) => packRoleOk(n, modules, me as never) && packItemOk(n, me as never) && packHidesOk(n.href, modules, me as never, !!plantSimple) && easyOk(n, modules, easy, me as never) && (n.href !== "/apps" || myApps.length > 1) && (n.href !== "/team-chat" || myApps.length > 0) && (!n.app || userHasApp(me, n.module ?? "")) && roleOk(n, me) && (!n.feature || !!features?.[n.feature]));
  const usable = appNav.filter((n) => moduleOn(modules, n.module) && (!n.admin || isAdmin) && (!n.notAdmin || !isAdmin) && (!n.href.startsWith("/crm/inbox") && n.href !== "/crm/broadcasts" || whatsappEnabled) && (n.href !== "/crm/broadcasts" || !appsForUser(modules, user as never).some((a) => a.id === "whatsapp")));
  // The app's bar: the admin's arrangement (Settings → Mobile menu), else a pack's, else the built-in four
  const packBar = packMobileBar(modules, app);
  const builtIn = PHONE_BAR[app]?.filter((h) => usable.some((n) => n.href === h));
  const saved = mobileMenu?.[app] ?? (packBar ? { bar: packBar, more: [], hidden: [] } : builtIn?.length ? { bar: builtIn, more: [], hidden: [] } : undefined);
  const arranged = arrange(usable, saved, () => false);
  const shared = (h: string) => SHARED_HREFS.includes(h) || h === "/apps";
  const tabs = arranged.bar.filter((n) => !shared(n.href)).slice(0, 4);
  const tabHrefs = tabs.map((t) => t.href);
  const rest = (mobileMenu?.[app] ? arranged.more : usable.filter((n) => !tabHrefs.includes(n.href)).sort((x, y) => Number(!!x.admin) - Number(!!y.admin))).filter((n) => !shared(n.href) && !tabHrefs.includes(n.href));
  const chatItem = usable.find((n) => n.href === "/team-chat");
  const contactsItem = usable.find((n) => n.href === "/contacts");
  // CRM: Contacts sits with the daily pages; Social inbox is one tap from the Inbox tab's switch, so it isn't listed twice
  const crmRest = app === "crm" ? [...rest.filter((n) => !(n.href === "/crm/social" && tabHrefs.includes("/crm/inbox"))), ...(contactsItem ? [contactsItem] : [])] : rest;
  // Every app's other pages, grouped by what they're for and explained in a line
  const grouped = MORE_GROUPS.map((g) => ({ g, items: crmRest.filter((n) => (MORE_INFO[n.href]?.group ?? (n.label.toLowerCase().includes("setting") || n.label.toLowerCase().includes("setup") ? "Setup" : "Daily work")) === g) })).filter((x) => x.items.length);
  const hookAction = useCurrentPhoneAction();
  // A page can also mark its main button with data-phone-action; the floating button then presses it
  const [domAction, setDomAction] = useState<{ label: string; el: HTMLElement } | null>(null);
  // An open form can mark itself data-phone-nofab: the floating + would cover its fields
  const [noFab, setNoFab] = useState(false);
  useEffect(() => {
    let raf = 0;
    const scan = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(".app-shell [data-phone-action]");
        const label = el ? (el.dataset.phoneAction || el.textContent || "").trim() : "";
        setDomAction((cur) => (el ? (cur?.el === el && cur.label === label ? cur : { label, el }) : null));
        setNoFab(!!document.querySelector(".app-shell [data-phone-nofab]"));
      });
    };
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-phone-action", "disabled"] });
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, [pathname]);
  const phoneAction = hookAction ?? (domAction && !(domAction.el as HTMLButtonElement).disabled ? { label: domAction.label, onClick: () => { domAction.el.click(); document.querySelector(".app-shell main, .app-shell .page")?.scrollTo({ top: 0, behavior: "smooth" }); } } : null);
  const settingsItem = usable.find((n) => n.href === "/settings");
  const tech = !!packRoleHome(modules, me as never);
  const creates = createActions(modules, me as never, app);

  const isActive = (href: string) => (href === "/invoicing" || href === "/projects" || href === "/accounts" || href === "/inventory" || href === "/email" || href === "/calendar" || href === "/whatsapp" || href === "/inventory/plant" ? pathname === href : pathname === href || pathname.startsWith(href + "/")) || (href === "/crm/pipeline" && pathname.startsWith("/crm/leads")) || (href === "/projects/all" && pathname.startsWith("/projects/p/"));
  const current = tabs.findIndex((t) => isActive(t.href));
  const pendingIdx = pending ? tabs.findIndex((t) => t.href === pending) : -1;
  const activeIdx = sheet === "more" && !closing ? -1 : pendingIdx >= 0 ? pendingIdx : current;
  const moreOn = (sheet === "more" && !closing) || (activeIdx < 0 && !sheet && (rest.some((n) => isActive(n.href)) || pathname.startsWith("/team-chat") || pathname.startsWith("/contacts") || pathname === "/account" || pathname.startsWith("/account/") || pathname.startsWith("/settings")));
  const badgeFor = (href: string) => { const k = href === "/crm/inbox" ? "message" : href === "/crm/social" ? "social" : href === "/crm/tasks" ? "tasks" : ""; return k ? notifs.badges[k] ?? 0 : 0; };
  const chatBadge = notifs.badges["team-chat"] ?? 0;
  const curApp = APPS.find((a) => a.id === app) ?? APPS[0];
  const inApp = APPS.some((a) => a.prefixes.some((p) => pathname === p || pathname.startsWith(p + "/")));
  // Swiping and the floating + only on the bar's own pages, not on a lead, invoice or form inside them
  const onTab = tabs.some((t) => t.href === pathname);

  // Swipe left/right on a page in the bar to go to the next/previous one. The page follows your finger (like a
  // phone's own tabs); the direction is decided by the first few pixels, so a thumb's natural arc still counts,
  // and a sideways list (chips, a wide table) scrolls itself instead of changing page.
  useEffect(() => {
    if (!onTab || sheet) return;
    type G = { x0: number; y0: number; t0: number; lock: "" | "x" | "y"; dx: number; side: { el: Element; left: number }[]; panes: HTMLElement[] };
    let g: G | null = null;
    const W = () => window.innerWidth;
    const here = () => tabs.findIndex((t) => t.href === window.location.pathname);
    const neighbour = (dx: number) => { const i = here(); return i < 0 ? undefined : tabs[i + (dx < 0 ? 1 : -1)]; };
    const visibleDialog = () => [...document.querySelectorAll("[role=dialog],[aria-modal=true]")].some((d) => d.getClientRects().length > 0);
    /** Sideways scrollers under the finger (a chip row, a wide table) — not the page itself, which scrolls up and down */
    const sideScrollers = (t: Element) => {
      const out: { el: Element; left: number }[] = [];
      for (let e: Element | null = t; e && e !== document.body; e = e.parentElement) {
        const cs = getComputedStyle(e);
        const sideways = (cs.overflowX === "auto" || cs.overflowX === "scroll") && e.scrollWidth > e.clientWidth + 2;
        if (sideways && !(e.scrollHeight > e.clientHeight + 2 && e.clientWidth >= W() - 2)) out.push({ el: e, left: e.scrollLeft });
      }
      return out;
    };
    const paint = (dx: number, anim = false) => {
      if (!g) return;
      for (const el of g.panes) {
        el.style.transition = anim ? "transform .28s cubic-bezier(.22,1,.36,1), opacity .28s" : "none";
        el.style.transform = dx ? `translateX(${dx}px)` : "";
        el.style.opacity = dx ? String(Math.max(0.55, 1 - Math.abs(dx) / (W() * 1.4))) : "";
      }
    };
    const clear = (panes: HTMLElement[]) => setTimeout(() => { for (const el of panes) { el.style.transition = ""; el.style.transform = ""; el.style.opacity = ""; } }, 320);
    const start = (e: TouchEvent) => {
      g = null;
      if (e.touches.length !== 1 || visibleDialog()) return;
      const t = e.touches[0], target = e.target as Element | null;
      if (t.clientX < 20 || t.clientX > W() - 20) return; // the phone's own Back gesture lives at the edges
      if (!target?.closest || target.closest("input,textarea,select,[contenteditable=true],[role=slider],[data-no-swipe]")) return;
      const panes = [...document.querySelectorAll<HTMLElement>(".app-shell > :not(aside)")];
      g = { x0: t.clientX, y0: t.clientY, t0: Date.now(), lock: "", dx: 0, side: sideScrollers(target), panes };
    };
    const move = (e: TouchEvent) => {
      if (!g || e.touches.length !== 1) return;
      const t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
      if (!g.lock) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        g.lock = Math.abs(dx) > Math.abs(dy) * 1.15 ? "x" : "y";
        if (g.lock === "y") { g = null; return; }
        // A sideways list that can still scroll this way takes the gesture
        if (g.side.some(({ el }) => (dx < 0 ? el.scrollLeft < el.scrollWidth - el.clientWidth - 1 : el.scrollLeft > 1))) { g = null; return; }
      }
      // Follow the finger; with no page that way, resist like a rubber band
      g.dx = neighbour(dx) ? dx * 0.9 : dx * 0.25;
      paint(g.dx);
    };
    const end = () => {
      const s = g; g = null;
      if (!s || s.lock !== "x") return;
      const dx = s.dx, ms = Math.max(1, Date.now() - s.t0);
      const next = neighbour(dx);
      const far = Math.abs(dx) > Math.min(90, W() * 0.24);
      const flick = Math.abs(dx) > 40 && Math.abs(dx) / ms > 0.45;
      if (next && (far || flick)) {
        try { navigator.vibrate?.(8); } catch { /* no vibration */ }
        document.documentElement.dataset.swipe = dx < 0 ? "next" : "prev";
        setTimeout(() => { delete document.documentElement.dataset.swipe; }, 450);
        tap(next.href);
        router.push(next.href);
        clear(s.panes);
      } else {
        g = s; paint(0, true); g = null; clear(s.panes);
      }
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", end, { passive: true });
    window.addEventListener("touchcancel", end, { passive: true });
    return () => {
      window.removeEventListener("touchstart", start); window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end); window.removeEventListener("touchcancel", end);
    };
  }, [onTab, sheet, current, tabs, router]);

  // The floating + tucks away while you scroll down a list and comes back when you scroll up
  const [fabHidden, setFabHidden] = useState(false);
  useEffect(() => {
    const last = new WeakMap<EventTarget, number>();
    const onScroll = (e: Event) => {
      const el = e.target instanceof Element ? e.target : document.scrollingElement;
      if (!el) return;
      const y = (el as Element).scrollTop, prev = last.get(el) ?? 0;
      if (Math.abs(y - prev) < 8) return;
      setFabHidden(y > prev && y > 60);
      last.set(el, y);
    };
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", onScroll, { capture: true });
  }, []);
  useEffect(() => { setFabHidden(false); }, [pathname]);

  if (!portal) return null;
  const open = !!sheet;
  const row = (href: string, label: string, Icon: typeof Mail, extra?: React.ReactNode) => (
    <Link key={href} href={href} onClick={() => tap()} className="m-row"><Icon className="w-[18px] h-[18px] text-muted-foreground" /><span className="flex-1">{label}</span>{extra}<ChevronRight className="w-4 h-4 text-muted-foreground/60" /></Link>
  );

  const richRow = (n: { href: string; label: string; icon: typeof Mail }, tone: string) => {
    const b = badgeFor(n.href);
    return (
      <Link key={n.href} href={n.href} onClick={() => tap()} className="m-row !min-h-[60px]">
        <span className={`grid size-9 shrink-0 place-items-center rounded-[11px] ${tone}`}><n.icon className="w-[18px] h-[18px]" /></span>
        <span className="flex-1 min-w-0"><span className="block truncate font-medium">{n.label === "WhatsApp" ? "Inbox" : n.label}</span>{MORE_INFO[n.href] && <span className="block truncate text-xs text-muted-foreground">{MORE_INFO[n.href].desc}</span>}</span>
        {b > 0 && <span className={`rounded-full ${n.href === "/crm/tasks" ? "bg-red-500" : "bg-green-500"} px-1.5 text-xs font-semibold text-white`}>{b}</span>}
        <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground/60" />
      </Link>
    );
  };

  return createPortal(
    <div className="md:hidden">
      {bellOpen && <NotificationPanel {...notifs} onClose={() => setBellOpen(false)} />}

      {open && (
        <div className="mobile-more-open fixed inset-0 z-[36]" onClick={closeSheet}>
          <div className={`absolute inset-0 bg-slate-950/45 transition-opacity duration-200 ${closing ? "opacity-0" : "fade-in-fast"}`} />
          <div role="dialog" aria-label={sheet === "create" ? "Create" : "More"} onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape") closeSheet(); }}
            className={`${closing ? "translate-y-full" : "sheet-up"} mobile-more-sheet transition-transform duration-200 absolute left-0 right-0 flex flex-col overflow-hidden rounded-t-[28px] bg-background text-foreground shadow-2xl`}>
            <div className="flex justify-center pt-2.5 pb-1"><span className="h-1.5 w-10 rounded-full bg-border" /></div>
            <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-5 space-y-5">
              <div className="flex items-center gap-3 pt-1">
                <h2 className="text-xl font-bold mr-auto">{sheet === "create" ? "Create" : curApp.short}</h2>
                {sheet === "more" && <BellButton unread={notifs.unread} onClick={() => { closeSheet(); setBellOpen(true); }} className="p-2" />}
                <button type="button" onClick={closeSheet} className="grid size-9 place-items-center rounded-full bg-muted text-muted-foreground" aria-label="Close"><X className="w-4 h-4" /></button>
              </div>

              {sheet === "create" && (
                <div className="grid grid-cols-4 gap-2">
                  {creates.map((c) => (
                    <Link key={c.href} href={c.href} onClick={() => tap()} className="m-press flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-card border border-border/60 h-[88px] px-1 text-center text-xs font-semibold">
                      <span className={`grid size-10 place-items-center rounded-[13px] ${c.tone}`}><c.icon className="w-5 h-5" /></span>
                      <span className="leading-tight">{c.label}</span>
                    </Link>
                  ))}
                </div>
              )}

              {sheet === "more" && <>
                {grouped.map(({ g, items }) => (
                  <section key={g}>
                    <h3 className="m-group-label">{g}</h3>
                    <div className="m-list">{items.map((n) => richRow(n, GROUP_TONE[g]))}</div>
                  </section>
                ))}
                {myApps.length > 1 && (
                  <section>
                    <h3 className="m-group-label">Switch app</h3>
                    <div className="grid grid-cols-4 gap-y-3 gap-x-2">
                      <Link href="/apps" onClick={() => tap()} className="m-press flex flex-col items-center gap-1.5 text-xs font-medium"><span className={`grid size-14 place-items-center rounded-[18px] bg-[#0b1b3a] text-white ${pathname === "/apps" ? "ring-2 ring-offset-2 ring-offset-background ring-indigo-600" : ""}`}><House className="w-6 h-6" /></span>Home</Link>
                      {myApps.map((a) => (
                        <Link key={a.id} href={a.home} onClick={() => tap()} aria-current={a.id === app ? "true" : undefined} className="m-press flex flex-col items-center gap-1.5 text-xs font-medium text-center">
                          <span className={`rounded-[18px] ${a.id === app && inApp ? "ring-2 ring-offset-2 ring-offset-background ring-indigo-600" : ""}`}><AppMark id={a.id} className="size-14 rounded-[18px]" /></span>
                          {a.short}
                        </Link>
                      ))}
                    </div>
                  </section>
                )}
                <section>
                  <h3 className="m-group-label">You</h3>
                  <div className="m-list">
                    <Link href="/account" onClick={() => tap()} className="m-row">
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#0b1b3a] text-white text-sm font-bold">{(user?.name?.[0] || brandName[0] || "?").toUpperCase()}</span>
                      <span className="flex-1 min-w-0"><span className="block truncate">{user?.name ?? "…"}</span><span className="block text-xs text-muted-foreground">My account, password, calendar</span></span>
                      <ChevronRight className="w-4 h-4 text-muted-foreground/60" />
                    </Link>
                    {row("/account#apps", "Install apps", Smartphone)}
                    {chatItem && row("/team-chat", "Team Chat", MessagesSquare, chatBadge > 0 ? <span className="rounded-full bg-indigo-600 px-1.5 text-xs font-semibold text-white">{chatBadge}</span> : null)}
                    {contactsItem && app !== "crm" && row("/contacts", "Contacts", BookUser)}
                    {settingsItem && row(settingsHref(app, pathname), "Settings", Settings, <span className="text-xs text-muted-foreground">Best on a computer</span>)}
                    {notifState !== "unsupported" && notifState !== "granted" && (
                      <button onClick={enableNotifications} disabled={notifState === "denied"} className="m-row w-full text-left disabled:opacity-50"><Bell className="w-[18px] h-[18px] text-muted-foreground" /><span className="flex-1">{notifState === "denied" ? "Notifications blocked in the browser" : "Turn on notifications"}</span></button>
                    )}
                    <div className="m-row"><span className="flex-1">Appearance</span><ThemeToggle /></div>
                  </div>
                </section>
                <UpdateNotice />
                <button onClick={logout} className="m-press w-full h-12 rounded-2xl bg-card border border-border/60 text-sm font-semibold text-red-600 dark:text-red-400 flex items-center justify-center gap-2"><LogOut className="w-4 h-4" /> Sign out</button>
              </>}
            </div>
          </div>
        </div>
      )}

      {/* The page's own main action (Book in, New lead…) floats above the bar; on the app's main pages without one, Create */}
      {phoneAction && !sheet ? (
        phoneAction.href ? (
          <Link href={phoneAction.href} onClick={() => tap()} aria-label={phoneAction.label}
            className={`m-fab fixed right-4 z-[35] flex h-14 items-center gap-2 rounded-2xl bg-indigo-600 pl-4 pr-5 text-[15px] font-semibold text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.7)] transition-all duration-200 active:scale-95 ${fabHidden ? "!pr-4" : ""}`}>
            {phoneAction.icon ? <phoneAction.icon className="w-[22px] h-[22px]" strokeWidth={2.2} /> : <Plus className="w-[22px] h-[22px]" strokeWidth={2.4} />}
            <span className={`overflow-hidden whitespace-nowrap transition-[max-width] duration-200 ${fabHidden ? "max-w-0" : "max-w-48"}`}>{phoneAction.label}</span>
          </Link>
        ) : (
          <button type="button" onClick={() => { tap(); phoneAction.onClick?.(); }} aria-label={phoneAction.label}
            className={`m-fab fixed right-4 z-[35] flex h-14 items-center gap-2 rounded-2xl bg-indigo-600 pl-4 pr-5 text-[15px] font-semibold text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.7)] transition-all duration-200 active:scale-95 ${fabHidden ? "!pr-4" : ""}`}>
            {phoneAction.icon ? <phoneAction.icon className="w-[22px] h-[22px]" strokeWidth={2.2} /> : <Plus className="w-[22px] h-[22px]" strokeWidth={2.4} />}
            <span className={`overflow-hidden whitespace-nowrap transition-[max-width] duration-200 ${fabHidden ? "max-w-0" : "max-w-48"}`}>{phoneAction.label}</span>
          </button>
        )
      ) : !noFab && creates.length > 0 && !tech && (inApp || pathname === "/apps") && !pathname.startsWith("/crm/inbox") && !pathname.startsWith("/crm/social") && pathname !== "/email" && (onTab || pathname === "/apps" || APPS.some((a) => a.home === pathname)) && (
        <button type="button" onClick={() => toggle("create")} aria-label="Create" aria-expanded={sheet === "create"}
          className={`m-fab fixed right-4 z-[35] grid size-14 place-items-center rounded-2xl bg-indigo-600 text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.7)] transition-[transform,opacity] duration-200 active:scale-90 ${fabHidden && !sheet ? "translate-y-24 opacity-0 pointer-events-none" : ""}`}>
          <Plus className={`w-6 h-6 transition-transform duration-300 ${sheet === "create" && !closing ? "rotate-45" : ""}`} strokeWidth={2.4} />
        </button>
      )}

      <nav aria-label={`${curApp.short} menu`} className="m-bar fixed bottom-0 inset-x-0 z-[35] flex items-stretch"
        style={{ height: "var(--mobile-nav-h)", paddingBottom: "var(--mobile-nav-inset)" }}>
        {/* The highlight slides to the current page as you tap or swipe */}
        {activeIdx >= 0 && <span aria-hidden className="m-indicator" style={{ width: `${100 / (tabs.length + 1)}%`, transform: `translateX(${activeIdx * 100}%)` }} />}
        {tabs.map((t, i) => {
          const on = activeIdx === i, b = badgeFor(t.href);
          return (
            <Link key={t.href} href={t.href} onClick={() => tap(t.href)} aria-current={on ? "page" : undefined} className={`m-tab flex-1 ${on ? "m-tab-on" : ""} ${pending === t.href ? "animate-pulse" : ""}`}>
              <span className="relative"><t.icon className="w-[22px] h-[22px]" strokeWidth={on ? 2.4 : 1.9} />
                {b > 0 && <span className={`m-badge ${t.href === "/crm/tasks" ? "bg-red-500" : "bg-green-500"}`}>{b > 9 ? "9+" : b}</span>}
              </span>
              <span className="truncate max-w-full px-1">{PHONE_LABEL[t.href] ?? t.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={() => toggle("more")} aria-expanded={sheet === "more"} className={`m-tab flex-1 ${moreOn ? "m-tab-on" : ""}`}>
          <span className="relative"><LayoutGrid className="w-[22px] h-[22px]" strokeWidth={moreOn ? 2.4 : 1.9} />
            {(notifs.unread > 0 || chatBadge > 0) && <span className="absolute -top-0.5 -right-1 size-2.5 rounded-full bg-red-500 ring-2 ring-background" />}
          </span>
          More
        </button>
      </nav>
    </div>, portal,
  );
}

/** What the + button can create here: the current app's things first, then the rest. Only what this person may do. */
function createActions(modules: string[], user: { role: string; appRoles?: Record<string, string | undefined>; apps?: string[] | null } | null | undefined, app: AppId) {
  if (!user) return [];
  const isAdmin = user.role === "admin";
  const has = (m: string) => moduleOn(modules, m) && userHasApp(user, m);
  const invoiceRole = isAdmin ? "accountant" : user.appRoles?.invoice ?? "sales";
  const accountsRole = isAdmin ? "accountant" : user.appRoles?.accounts ?? "staff";
  const invRole = baseInvRole(user.appRoles?.inventory, isAdmin);
  const blue = "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300", teal = APP_TILE.invoice.tone, amber = APP_TILE.projects.tone, violet = APP_TILE.accounts.tone, purple = APP_TILE.inventory.tone;
  const green = "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300", orange = "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300";
  const all: { app: AppId; label: string; href: string; icon: typeof Mail; tone: string; show: boolean }[] = [
    { app: "crm", label: "Lead", href: "/crm/leads/new", icon: UserRound, tone: blue, show: has("crm") },
    { app: "crm", label: "Repair job", href: "/crm/repair?new=1", icon: Wrench, tone: green, show: has("crm") && moduleOn(modules, "repair") },
    { app: "crm", label: "Follow-up", href: "/crm/tasks", icon: ListChecks, tone: blue, show: has("crm") },
    { app: "invoice", label: "Invoice", href: "/invoicing/invoices/new", icon: FileText, tone: teal, show: has("invoice") && invoiceRole !== "viewer" },
    { app: "invoice", label: "Quote", href: "/invoicing/invoices/new?type=quote", icon: FileText, tone: teal, show: has("invoice") && invoiceRole !== "viewer" },
    { app: "accounts", label: "Expense", href: "/accounts/expenses/new", icon: ReceiptText, tone: violet, show: has("accounts") && accountsRole !== "viewer" },
    { app: "accounts", label: "Bill", href: "/accounts/expenses/new?kind=bill", icon: Banknote, tone: violet, show: has("accounts") && accountsRole === "accountant" },
    { app: "projects", label: "Project task", href: "/projects/tasks?new=1", icon: ListChecks, tone: amber, show: has("projects") },
    { app: "inventory", label: "Stock in/out", href: "/inventory/stock", icon: ArrowLeftRight, tone: purple, show: has("inventory") && invRole !== "viewer" },
    { app: "inventory", label: "Purchase order", href: "/inventory/purchases/new", icon: ShoppingCart, tone: purple, show: has("inventory") && invRole === "manager" },
    { app: "hr", label: "Staff member", href: "/hr/staff/new", icon: UsersRound, tone: "bg-pink-100 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300", show: has("hr") && (user.role === "admin" || user.appRoles?.hr === "manager") },
    { app: "calendar", label: "Meeting", href: "/calendar?new=1", icon: CalendarDays, tone: APP_TILE.calendar.tone, show: has("calendar") },
    { app: "inventory", label: "Production", href: "/inventory/plant/production?new=1", icon: Factory, tone: orange, show: has("inventory") && moduleOn(modules, "bottling") },
    { app: "crm", label: "Contact", href: "/contacts?new=1", icon: BookUser, tone: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200", show: true },
  ];
  const shown = all.filter((a) => a.show);
  return [...shown.filter((a) => a.app === app && a.label !== "Contact"), ...shown.filter((a) => a.app !== app || a.label === "Contact")];
}
