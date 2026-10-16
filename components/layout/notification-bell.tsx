"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck, X } from "lucide-react";

type Item = { id: string; kind: string; title: string; body: string; url: string | null; createdAt: string; readAt: string | null };

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** Polls the signed-in person's notifications. */
export function useNotifications() {
  const [items, setItems] = useState<Item[]>([]);
  const [unread, setUnread] = useState(0);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/notifications", { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      setItems(d.items); setUnread(d.unread);
    } catch { /* offline: keep what we have */ }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);
  const markRead = useCallback(async (id?: string) => {
    setItems((xs) => xs.map((x) => (!id || x.id === id ? { ...x, readAt: x.readAt ?? new Date().toISOString() } : x)));
    setUnread((u) => (id ? Math.max(0, u - 1) : 0));
    await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(id ? { id } : {}) }).catch(() => {});
  }, []);
  return { items, unread, markRead, reload: load };
}

export function BellButton({ unread, onClick, className = "" }: { unread: number; onClick: () => void; className?: string }) {
  return (
    <button onClick={onClick} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className={`relative p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground ${className}`}>
      <Bell className="w-4 h-4" />
      {unread > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-semibold flex items-center justify-center">{unread > 9 ? "9+" : unread}</span>
      )}
    </button>
  );
}

/** The list itself, shown as a popover on desktop and a sheet above the tab bar on phones. */
export function NotificationPanel({ items, unread, markRead, onClose, anchor = "left" }: { items: Item[]; unread: number; markRead: (id?: string) => void; onClose: () => void; anchor?: "left" | "right" }) {
  const router = useRouter();
  const open = (n: Item) => {
    if (!n.readAt) markRead(n.id);
    onClose();
    if (n.url) router.push(n.url);
  };
  return (
    <div className="fixed inset-0 z-[60]" onClick={onClose}>
      <div
        role="dialog" aria-label="Notifications" onClick={(e) => e.stopPropagation()}
        className={`sheet-up md:animate-none absolute left-0 right-0 bottom-[var(--mobile-nav-h)] md:bottom-auto md:top-14 ${anchor === "right" ? "md:right-3 md:left-auto" : "md:left-3 md:right-auto"} md:w-80 max-h-[70dvh] md:max-h-[28rem] flex flex-col rounded-t-2xl md:rounded-xl border bg-popover text-popover-foreground shadow-2xl`}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b shrink-0">
          <h2 className="font-semibold text-sm mr-auto">Notifications</h2>
          {unread > 0 && (
            <button onClick={() => markRead()} className="inline-flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400 hover:underline"><CheckCheck className="w-3.5 h-3.5" /> Mark all read</button>
          )}
          <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        <ul className="overflow-y-auto">
          {items.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted-foreground">Nothing yet. New leads, assignments and due tasks show up here.</li>}
          {items.map((n) => (
            <li key={n.id}>
              <button onClick={() => open(n)} className="w-full text-left px-4 py-3 flex gap-3 hover:bg-accent border-b last:border-b-0">
                <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${n.readAt ? "bg-transparent" : "bg-indigo-500"}`} />
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${n.readAt ? "" : "font-semibold"}`}>{n.title}</span>
                  {n.body && <span className="block text-sm text-muted-foreground truncate">{n.body}</span>}
                  <span className="block text-xs text-muted-foreground mt-0.5">{ago(n.createdAt)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
