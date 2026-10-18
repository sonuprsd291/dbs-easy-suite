"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellRing, CheckCheck, Clock, MessageCircle, UserCheck, UserPlus, Volume2, VolumeX, X } from "lucide-react";
import Link from "next/link";
import { celebrate } from "@/lib/celebrate";
import { installSoundUnlock, playAlert, setCustomSound, setSoundOn, soundOn } from "@/lib/sound";
import { LIVE_EVENT } from "@/components/layout/use-live-refresh";
import { usePublicConfig } from "@/components/auth/use-public-config";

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
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [unread, setUnread] = useState(0);
  const [badges, setBadges] = useState<Record<string, number>>({});
  const seen = useRef<Set<string> | null>(null);
  const { soundUrl } = usePublicConfig();
  useEffect(() => setCustomSound(soundUrl), [soundUrl]);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/notifications", { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      // tell the person about anything that arrived while the CRM is open (not on first load)
      if (seen.current) {
        const fresh = (d.items as Item[]).filter((n) => !n.readAt && !seen.current!.has(`${n.id}@${n.createdAt}`));
        // sound for every important alert, even if this tab is in the background (not for "deal won" cheers)
        if (fresh.length) window.dispatchEvent(new Event(LIVE_EVENT));
        const loud = fresh.filter((n) => !/won a deal/i.test(n.title));
        if (loud.some((n) => /^New (WhatsApp )?lead/i.test(n.title))) playAlert("lead");
        else if (loud.some((n) => n.kind === "message")) playAlert("message");
        else if (loud.length) playAlert("task");
        if (fresh.length && document.visibilityState === "visible") {
          const n = fresh[0];
          celebrate(fresh.length > 1 ? `${n.title} and ${fresh.length - 1} more` : `${n.title}${n.body ? `: ${n.body}` : ""}`.slice(0, 90), false,
            n.url ? { label: "Open", run: () => router.push(n.url!) } : undefined);
        }
      }
      seen.current = new Set((d.items as Item[]).map((n) => `${n.id}@${n.createdAt}`));
      setItems(d.items); setUnread(d.unread); setBadges(d.badges ?? {});
    } catch { /* offline: keep what we have */ }
  }, []);
  useEffect(() => {
    installSoundUnlock();
    load();
    const t = setInterval(load, 8000);
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);
  const markRead = useCallback(async (id?: string) => {
    setItems((xs) => xs.map((x) => (!id || x.id === id ? { ...x, readAt: x.readAt ?? new Date().toISOString() } : x)));
    setUnread((u) => (id ? Math.max(0, u - 1) : 0));
    await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(id ? { id } : {}) }).catch(() => {});
  }, []);
  return { items, unread, badges, markRead, reload: load };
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

const KIND: Record<string, { icon: typeof Bell; tint: string }> = {
  lead: { icon: UserPlus, tint: "bg-indigo-100 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300" },
  message: { icon: MessageCircle, tint: "bg-green-100 text-green-600 dark:bg-green-950 dark:text-green-300" },
  assigned: { icon: UserCheck, tint: "bg-violet-100 text-violet-600 dark:bg-violet-950 dark:text-violet-300" },
  task: { icon: Clock, tint: "bg-amber-100 text-amber-600 dark:bg-amber-950 dark:text-amber-300" },
};

function dayGroup(iso: string): string {
  const d = new Date(iso), now = new Date();
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : "Earlier";
}

/** The list itself, shown as a popover on desktop and a sheet above the tab bar on phones. */
export function NotificationPanel({ items, unread, markRead, onClose, anchor = "left" }: { items: Item[]; unread: number; badges?: Record<string, number>; markRead: (id?: string) => void; onClose: () => void; anchor?: "left" | "right" }) {
  const router = useRouter();
  const [tab, setTab] = useState<"all" | "unread">("all");
  const [sound, setSound] = useState(true);
  useEffect(() => setSound(soundOn()), []);
  const open = (n: Item) => {
    if (!n.readAt) markRead(n.id);
    onClose();
    if (n.url) router.push(n.url);
  };
  const shown = tab === "unread" ? items.filter((n) => !n.readAt) : items;
  const groups = ["Today", "Yesterday", "Earlier"].map((g) => [g, shown.filter((n) => dayGroup(n.createdAt) === g)] as const).filter(([, l]) => l.length);
  return (
    <div className="fixed inset-0 z-[60] bg-black/20 md:bg-transparent" onClick={onClose}>
      <div
        role="dialog" aria-label="Notifications" onClick={(e) => e.stopPropagation()}
        className={`sheet-up md:animate-none absolute left-0 right-0 bottom-[var(--mobile-nav-h)] md:bottom-auto md:top-14 ${anchor === "right" ? "md:right-3 md:left-auto" : "md:left-3 md:right-auto"} md:w-96 max-h-[75dvh] md:max-h-[34rem] flex flex-col rounded-t-2xl md:rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden`}
      >
        <div className="flex items-center gap-2 px-4 pt-3 pb-2 shrink-0">
          <h2 className="font-semibold text-base mr-auto">Notifications</h2>
          <button onClick={() => { const n = !sound; setSound(n); setSoundOn(n); if (n) playAlert("lead"); }} aria-label={sound ? "Mute alert sounds" : "Turn on alert sounds"} title={sound ? "Sound on" : "Sound off"} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground">
            {sound ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          {unread > 0 && (
            <button onClick={() => markRead()} className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"><CheckCheck className="w-3.5 h-3.5" /> Mark all read</button>
          )}
          <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex gap-1.5 px-4 pb-2 border-b shrink-0">
          {([["all", "All"], ["unread", `Unread${unread ? ` ${unread}` : ""}`]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${tab === k ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:bg-muted"}`}>{label}</button>
          ))}
        </div>
        <div className="overflow-y-auto flex-1">
          {shown.length === 0 && (
            <div className="px-4 py-12 text-center">
              <span className="mx-auto mb-3 w-11 h-11 rounded-full bg-muted flex items-center justify-center"><BellRing className="w-5 h-5 text-muted-foreground" /></span>
              <p className="text-sm font-medium">{tab === "unread" ? "You're all caught up" : "Nothing yet"}</p>
              <p className="text-xs text-muted-foreground mt-1">New leads, WhatsApp messages, assignments and due tasks show up here.</p>
            </div>
          )}
          {groups.map(([g, list]) => (
            <section key={g}>
              <h3 className="sticky top-0 bg-popover/95 backdrop-blur px-4 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{g}</h3>
              <ul>
                {list.map((n) => {
                  const k = KIND[n.kind] ?? { icon: Bell, tint: "bg-muted text-muted-foreground" };
                  const Icon = k.icon;
                  return (
                    <li key={n.id}>
                      <button onClick={() => open(n)} className={`w-full text-left px-4 py-3 flex gap-3 items-start hover:bg-accent transition-colors ${n.readAt ? "" : "bg-indigo-50/60 dark:bg-indigo-950/20"}`}>
                        <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${k.tint}`}><Icon className="w-4 h-4" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline gap-2">
                            <span className={`text-sm truncate ${n.readAt ? "font-medium" : "font-semibold"}`}>{n.title}</span>
                            <span className="ml-auto text-[11px] text-muted-foreground shrink-0">{ago(n.createdAt)}</span>
                          </span>
                          {n.body && <span className="block text-[13px] text-muted-foreground line-clamp-2">{n.body}</span>}
                        </span>
                        {!n.readAt && <span aria-label="Unread" className="mt-2 w-2 h-2 rounded-full bg-indigo-500 shrink-0" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        <Link href="/account" onClick={onClose} className="shrink-0 border-t px-4 py-2.5 text-xs text-muted-foreground hover:text-foreground hover:bg-accent flex items-center gap-1.5">
          <BellRing className="w-3.5 h-3.5" /> Phone &amp; email alert settings
        </Link>
      </div>
    </div>
  );
}
