"use client";

import { w } from "@/lib/words";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellRing, CheckCheck, Clock, MessageCircle, UserCheck, UserPlus, Volume2, VolumeX, X } from "lucide-react";
import Link from "next/link";
import { notify, type NotifyKind } from "@/lib/toast";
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

type NotifState = { items: Item[]; unread: number; badges: Record<string, number> };

/**
 * One notification poller per browser tab, shared by every part of the screen that shows them
 * (sidebar bell, pipeline badges…). Each used to poll on its own, so a new lead popped up and
 * chimed once per copy. Popups are also claimed across tabs, so several open tabs show one.
 */
const store = {
  state: { items: [], unread: 0, badges: {} } as NotifState,
  subs: new Set<(s: NotifState) => void>(),
  seen: null as Set<string> | null,
  timer: null as ReturnType<typeof setTimeout> | null,
  loading: false,
};
let navigate: ((url: string) => void) | null = null;

/** Which card style a notification gets. */
const kindOf = (n: Item): NotifyKind =>
  /won a deal/i.test(n.title) ? "won" : /lead/i.test(n.title) || n.kind === "lead" ? "lead" : n.kind === "message" || n.kind === "social" || /whatsapp|message/i.test(n.title) ? "message" : /task|follow|remind|due/i.test(`${n.kind} ${n.title}`) ? "task" : "info";

const SHOWN_KEY = "notif.shown";
/** True the first time any tab asks about this notification; false after that (so only one tab pops it up). */
function claim(key: string): boolean {
  try {
    const raw = localStorage.getItem(SHOWN_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (list.includes(key)) return false;
    localStorage.setItem(SHOWN_KEY, JSON.stringify([...list, key].slice(-200)));
    return true;
  } catch { return true; }
}

async function loadNotifications() {
  if (store.loading) return;
  store.loading = true;
  try {
    const r = await fetch("/api/notifications", { cache: "no-store" });
    if (!r.ok) return;
    const d = await r.json();
    const items = d.items as Item[];
    // Tell the person about anything that arrived while the app is open (not on first load)
    if (store.seen) {
      const fresh = items.filter((n) => !n.readAt && !store.seen!.has(`${n.id}@${n.createdAt}`));
      if (fresh.length) window.dispatchEvent(new Event(LIVE_EVENT));
      const mine = fresh.filter((n) => claim(`${n.id}@${n.createdAt}`));
      // Sound for every important alert, even in a background tab (not for "deal won" cheers)
      const loud = mine.filter((n) => !/won a deal/i.test(n.title));
      if (loud.some((n) => /^New (WhatsApp )?lead/i.test(n.title))) playAlert("lead");
      else if (loud.some((n) => n.kind === "message" || n.kind === "social")) playAlert("message");
      else if (loud.length) playAlert("task");
      if (mine.length && document.visibilityState === "visible") {
        const n = mine[0];
        notify({ title: n.title, body: n.body || undefined, kind: kindOf(n), more: mine.length - 1 || undefined,
          action: n.url ? { label: "Open", run: () => navigate?.(n.url!) } : undefined });
      }
    } else {
      // First load in this tab: everything already there counts as shown
      for (const n of items) claim(`${n.id}@${n.createdAt}`);
    }
    store.seen = new Set(items.map((n) => `${n.id}@${n.createdAt}`));
    store.state = { items, unread: d.unread, badges: d.badges ?? {} };
    for (const f of store.subs) f(store.state);
  } catch { /* offline: keep what we have */ }
  finally { store.loading = false; }
}

/** Quick while the app is in front, slow in a background tab. */
function schedule() {
  if (store.timer) clearTimeout(store.timer);
  if (!store.subs.size) { store.timer = null; return; }
  store.timer = setTimeout(async () => { await loadNotifications(); schedule(); }, document.visibilityState === "visible" ? 4000 : 20000);
}
function onVisible() { if (document.visibilityState === "visible") { void loadNotifications(); schedule(); } }

/** The signed-in person's notifications (shared poller). */
export function useNotifications() {
  const router = useRouter();
  const [state, setState] = useState<NotifState>(store.state);
  const { soundUrl } = usePublicConfig();
  useEffect(() => setCustomSound(soundUrl), [soundUrl]);
  useEffect(() => { navigate = (url) => router.push(url); }, [router]);
  useEffect(() => {
    installSoundUnlock();
    store.subs.add(setState);
    setState(store.state);
    if (store.subs.size === 1) {
      document.addEventListener("visibilitychange", onVisible);
      void loadNotifications(); schedule();
    }
    return () => {
      store.subs.delete(setState);
      if (!store.subs.size) { document.removeEventListener("visibilitychange", onVisible); if (store.timer) clearTimeout(store.timer); store.timer = null; }
    };
  }, []);
  const markRead = useCallback(async (id?: string) => {
    const items = store.state.items.map((x) => (!id || x.id === id ? { ...x, readAt: x.readAt ?? new Date().toISOString() } : x));
    store.state = { ...store.state, items, unread: id ? Math.max(0, store.state.unread - 1) : 0 };
    for (const f of store.subs) f(store.state);
    await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(id ? { id } : {}) }).catch(() => {});
  }, []);
  return { items: state.items, unread: state.unread, badges: state.badges, markRead, reload: loadNotifications };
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
                            <span className={`text-sm truncate ${n.readAt ? "font-medium" : "font-semibold"}`}>{w(n.title)}</span>
                            <span className="ml-auto text-[11px] text-muted-foreground shrink-0">{ago(n.createdAt)}</span>
                          </span>
                          {n.body && <span className="block text-[13px] text-muted-foreground line-clamp-2">{w(n.body)}</span>}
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
