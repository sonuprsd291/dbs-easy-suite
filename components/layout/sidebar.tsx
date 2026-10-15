"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Kanban, ListChecks, MessageSquare, Bell, Settings, Users, LogOut, KeyRound } from "lucide-react";
import { useState, useEffect } from "react";
import { useCurrentUser, logout } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { ThemeToggle } from "@/components/theme/theme-toggle";

const NAV = [
  { icon: Kanban, label: "Pipeline", href: "/pipeline", admin: false },
  { icon: ListChecks, label: "Tasks", href: "/tasks", admin: false },
  { icon: MessageSquare, label: "WhatsApp", href: "/inbox", admin: false },
  { icon: Users, label: "Team", href: "/users", admin: true },
  { icon: Settings, label: "Settings", href: "/settings", admin: true },
];

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

export function Sidebar() {
  const pathname = usePathname();
  const [notifState, setNotifState] = useState<"default" | "granted" | "denied" | "unsupported">("default");
  const { brandName, brandColor, logoUrl, vapidPublicKey } = usePublicConfig();
  const { user, isAdmin } = useCurrentUser();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!("Notification" in window)) { setNotifState("unsupported"); return; }
    setNotifState(Notification.permission as "default" | "granted" | "denied");
  }, []);

  async function enableNotifications() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    const perm = await Notification.requestPermission();
    setNotifState(perm as "default" | "granted" | "denied");
    if (perm !== "granted") return;
    try {
      const reg = await navigator.serviceWorker.ready;
      const vapidKey = vapidPublicKey;
      if (!vapidKey) return;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey).buffer as ArrayBuffer,
      });
      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
    } catch (err) {
      console.warn("[push] subscribe failed:", err);
    }
  }

  return (
    <aside className="w-56 shrink-0 bg-background border-r flex flex-col h-full">
      <div className="p-4 border-b">
        <div className="flex items-center gap-2">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center overflow-hidden shrink-0"
            style={{ backgroundColor: logoUrl ? "transparent" : brandColor }}
          >
            {logoUrl ? (
              <img src={logoUrl} alt={brandName} className="w-full h-full object-contain" />
            ) : (
              <span className="text-white text-xs font-bold">{brandName[0]?.toUpperCase()}</span>
            )}
          </div>
          <span className="font-semibold text-sm">{brandName}</span>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1">
        {NAV.filter((n) => !n.admin || isAdmin).map(({ icon: Icon, label, href }) => {
          const active = pathname.startsWith(href) || (href === "/pipeline" && pathname.startsWith("/leads"));
          return (
            <Link
              key={label}
              href={href}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                active
                  ? "bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-medium"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </Link>
          );
        })}

        {notifState !== "unsupported" && notifState !== "granted" && (
          <button
            onClick={enableNotifications}
            disabled={notifState === "denied"}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed"
            title={notifState === "denied" ? "Notifications blocked — enable in browser settings" : "Get notified on new leads"}
          >
            <Bell className="w-4 h-4" />
            {notifState === "denied" ? "Notifications blocked" : "Enable notifications"}
          </button>
        )}
        {notifState === "granted" && (
          <div className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-green-600 dark:text-green-400">
            <Bell className="w-4 h-4" />
            Notifications on
          </div>
        )}
      </nav>

      <div className="p-3 border-t relative">
        {menuOpen && (
          <div className="absolute bottom-full left-3 right-3 mb-2 rounded-lg border bg-popover shadow-lg p-1 text-sm z-20">
            <div className="px-2 pt-1.5 pb-2">
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Theme</div>
              <ThemeToggle />
            </div>
            <div className="my-1 border-t" />
            <Link
              href="/account"
              className="flex items-center gap-2 px-3 py-2 rounded-md hover:bg-accent"
              onClick={() => setMenuOpen(false)}
            >
              <KeyRound className="w-4 h-4" /> Change password
            </Link>
            <button
              onClick={logout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-md hover:bg-accent text-red-600 dark:text-red-400"
            >
              <LogOut className="w-4 h-4" /> Sign out
            </button>
          </div>
        )}
        <button
          onClick={() => setMenuOpen((o) => !o)}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-accent text-sm"
        >
          <div
            className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
            style={{ backgroundColor: brandColor }}
          >
            <span className="text-white text-xs font-medium">{(user?.name?.[0] || "?").toUpperCase()}</span>
          </div>
          <div className="flex-1 min-w-0 text-left">
            <div className="text-sm truncate">{user?.name ?? "…"}</div>
            <div className="text-[11px] text-muted-foreground capitalize">{user?.role ?? ""}</div>
          </div>
        </button>
      </div>
    </aside>
  );
}
