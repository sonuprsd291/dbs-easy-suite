"use client";

/**
 * Today on a phone: one agenda, most urgent first. Overdue, then due today, then people waiting
 * for a reply, then new leads nobody has called. Every row has a one-tap call or tick.
 */
import { useState } from "react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { moduleOn } from "@/lib/modules";
import { PhoneWorkshop } from "@/components/packs/repair/cards";
import Link from "next/link";
import { Check, ChevronRight, MessageCircle, Phone, UserX } from "lucide-react";
import { w } from "@/lib/words";
import { celebrate } from "@/lib/celebrate";
import { formatDue } from "@/components/ui/datetime-field";
import { timeAgo } from "./time";
import { FollowUps } from "@/components/leads/follow-ups";

type L = { id: string; name: string; phone: string | null; company: string | null; stage: string; nextFollowUpAt: string | null; createdAt: string };
type T = { id: string; title: string; dueAt: string | null; leadId: string | null; leadName: string | null };
type C = { id: string; name: string; lastMsg: string | null; lastMsgAt: string | null; leadId: string | null };
export type TodayData = { followUps: L[]; tasks: T[]; untouched: L[]; unread: C[]; unassigned: number; idle?: (L & { idleSince: string })[]; idleTotal?: number; idleDays?: number };

type Item = { key: string; kind: "follow" | "task"; title: string; sub: string; when: string; late: boolean; href: string; phone?: string | null; taskId?: string; at: number };

const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("") || "?";
const TONES = ["bg-indigo-100 text-indigo-700", "bg-teal-100 text-teal-700", "bg-amber-100 text-amber-700", "bg-violet-100 text-violet-700", "bg-pink-100 text-pink-700", "bg-sky-100 text-sky-700"];
const tone = (s: string) => TONES[[...s].reduce((t, c) => t + c.charCodeAt(0), 0) % TONES.length] + " dark:bg-white/10 dark:text-white";

export function PhoneToday({ data, greeting, name, dateLabel, isAdmin, onChanged, game }: { data: TodayData | null; greeting: string; name: string; dateLabel: string; isAdmin: boolean; onChanged: () => void; game: React.ReactNode }) {
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [all, setAll] = useState<Record<string, boolean>>({});
  const { modules } = usePublicConfig();
  const repair = moduleOn(modules, "repair");
  const FOLD = 6;
  const folded = <X,>(key: string, list: X[]) => (all[key] ? list : list.slice(0, FOLD));
  const more = (key: string, n: number) => n > FOLD && !all[key] ? (
    <li><button type="button" onClick={() => setAll((a) => ({ ...a, [key]: true }))} className="w-full py-3 text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">Show all {n}</button></li>
  ) : null;
  const now = Date.now();
  const items: Item[] = data ? [
    ...data.followUps.map((l): Item => ({ key: `f${l.id}`, kind: "follow", title: `Follow up ${l.name}`, sub: [l.company, l.stage].filter(Boolean).join(" · "), when: l.nextFollowUpAt ? formatDue(l.nextFollowUpAt, { withDate: Date.parse(l.nextFollowUpAt) < now - 864e5 }) : "", late: !!l.nextFollowUpAt && Date.parse(l.nextFollowUpAt) < now, href: `/crm/leads/${l.id}`, phone: l.phone, at: l.nextFollowUpAt ? Date.parse(l.nextFollowUpAt) : now })),
    ...data.tasks.map((t): Item => ({ key: `t${t.id}`, kind: "task", title: t.title, sub: t.leadName ?? "Task", when: t.dueAt ? formatDue(t.dueAt) : "", late: !!t.dueAt && Date.parse(t.dueAt) < now, href: t.leadId ? `/crm/leads/${t.leadId}` : "/crm/tasks", taskId: t.id, at: t.dueAt ? Date.parse(t.dueAt) : now })),
  ].sort((a, b) => a.at - b.at) : [];
  const late = items.filter((i) => i.late), today = items.filter((i) => !i.late);
  const left = items.filter((i) => !done[i.key]).length;

  async function tick(i: Item) {
    if (!i.taskId) return;
    setDone((d) => ({ ...d, [i.key]: true }));
    const r = await fetch(`/api/tasks/${i.taskId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: true }) }).catch(() => null);
    if (!r || !r.ok) setDone((d) => ({ ...d, [i.key]: false })); else { celebrate("Nice one ✓", false); onChanged(); }
  }

  const row = (i: Item) => (
    <li key={i.key} className={`flex items-center gap-3 px-3.5 py-3 transition-opacity ${done[i.key] ? "opacity-40" : ""}`}>
      {i.taskId ? (
        <button type="button" onClick={() => void tick(i)} aria-label={`Mark "${i.title}" done`} className={`m-press grid size-10 shrink-0 place-items-center rounded-full border-2 ${done[i.key] ? "border-green-500 bg-green-500 text-white" : "border-border text-transparent"}`}><Check className="w-4 h-4" strokeWidth={3} /></button>
      ) : (
        <span className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold ${tone(i.title)}`}>{initials(i.title.replace(/^Follow up /, ""))}</span>
      )}
      <Link href={i.href} className="min-w-0 flex-1">
        <span className={`block truncate text-[15px] font-semibold ${done[i.key] ? "line-through" : ""}`}>{i.title}</span>
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><span className="truncate">{i.sub}</span>{i.when && <span className={`shrink-0 ${i.late ? "font-semibold text-red-600 dark:text-red-400" : ""}`}>· {i.when}</span>}</span>
      </Link>
      {i.phone && <a href={`tel:${i.phone}`} aria-label="Call" className="m-press grid size-10 shrink-0 place-items-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300"><Phone className="w-[18px] h-[18px]" /></a>}
    </li>
  );

  return (
    <div className="space-y-5 px-4 pb-8 pt-3">
      <header>
        <p className="text-[13px] text-muted-foreground">{dateLabel}</p>
        <h1 className="phone-title">{greeting}{name ? `, ${name}` : ""}</h1>
      </header>

      {/* The day in one glance: tap a number to jump to its list */}
      <section className="rounded-3xl bg-[#0b1b3a] p-4 text-white dark:border dark:border-white/10 dark:bg-[#0f2147]">
        <div className="flex items-baseline justify-between text-[13px]"><span className="text-[#b6c3df]">Your day</span><span className="font-semibold text-[#93bbfd]">{data ? (left ? `${left} to do` : "All done") : ""}</span></div>
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {[
            { n: late.length, label: "Overdue", href: "#overdue", red: true },
            { n: today.length, label: "Today", href: "#today" },
            { n: data?.unread.length ?? 0, label: "Chats", href: "#chats" },
            { n: data?.untouched.length ?? 0, label: "New", href: "#new" },
          ].map((t) => (
            <a key={t.label} href={t.href} className="m-press rounded-2xl bg-white/[.07] px-2 py-2.5 text-center">
              <span className={`block font-heading text-[22px] font-extrabold tabular-nums ${t.red && t.n ? "text-red-300" : ""}`}>{data ? t.n : "–"}</span>
              <span className="block truncate text-[11px] text-[#b6c3df]">{t.label}</span>
            </a>
          ))}
        </div>
      </section>

      {repair && <PhoneWorkshop />}

      {isAdmin && data && data.unassigned > 0 && (
        <Link href="/crm/pipeline" className="m-press phone-card flex items-center gap-3 p-3.5 text-sm">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"><UserX className="w-[18px] h-[18px]" /></span>
          <span className="flex-1"><span className="block font-semibold">{data.unassigned} {data.unassigned === 1 ? w("lead") : w("leads")} with no owner</span><span className="block text-xs text-muted-foreground">Your team can&apos;t see them until you assign them</span></span>
          <ChevronRight className="w-4 h-4 text-muted-foreground/60" />
        </Link>
      )}

      {!data && <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="phone-card h-20 animate-pulse" />)}</div>}

      <FollowUps onChanged={onChanged} empty={data && !items.length && !data.unread.length && !data.untouched.length ? (
        <div className="phone-card px-6 py-10 text-center">
          <p className="text-3xl">🎉</p>
          <p className="mt-2 font-semibold">You&apos;re all caught up</p>
          <p className="mt-1 text-sm text-muted-foreground">{w("No follow-ups, tasks or new leads waiting.")}</p>
        </div>
      ) : null} />

      {late.length > 0 && <section id="overdue" className="scroll-mt-4"><h2 className="m-group-label !text-red-600 dark:!text-red-400">Overdue · {late.length}</h2><ul className="phone-card divide-y divide-border/60 overflow-hidden">{folded("late", late).map(row)}{more("late", late.length)}</ul></section>}
      {today.length > 0 && <section id="today" className="scroll-mt-4"><h2 className="m-group-label">Due today · {today.length}</h2><ul className="phone-card divide-y divide-border/60 overflow-hidden">{folded("today", today).map(row)}{more("today", today.length)}</ul></section>}

      {data && data.unread.length > 0 && (
        <section id="chats" className="scroll-mt-4">
          <h2 className="m-group-label">Waiting for your reply · {data.unread.length}</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">
            {folded("chats", data.unread).map((c) => (
              <li key={c.id}><Link href="/crm/inbox" className="flex items-center gap-3 px-3.5 py-3">
                <span className={`relative grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold ${tone(c.name)}`}>{initials(c.name)}<span className="absolute -bottom-0.5 -right-0.5 grid size-4 place-items-center rounded-full bg-green-500 ring-2 ring-card"><MessageCircle className="size-2.5 text-white" /></span></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{c.name}</span><span className="block truncate text-[13px] text-muted-foreground">{c.lastMsg}</span></span>
                {c.lastMsgAt && <span className="shrink-0 text-xs font-semibold text-green-600 dark:text-green-400">{timeAgo(c.lastMsgAt)}</span>}
              </Link></li>
            ))}
            {more("chats", data.unread.length)}
          </ul>
        </section>
      )}

      {data && data.untouched.length > 0 && (
        <section id="new" className="scroll-mt-4">
          <h2 className="m-group-label">{w("New leads to call")} · {data.untouched.length}</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">
            {folded("new", data.untouched).map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-3.5 py-3">
                <span className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold ${tone(l.name)}`}>{initials(l.name)}</span>
                <Link href={`/crm/leads/${l.id}`} className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{l.name}</span><span className="block truncate text-[13px] text-muted-foreground">Came in {timeAgo(l.createdAt)}{l.company ? ` · ${l.company}` : ""}</span></Link>
                {l.phone && <a href={`tel:${l.phone}`} aria-label={`Call ${l.name}`} className="m-press grid size-10 shrink-0 place-items-center rounded-full bg-indigo-600 text-white"><Phone className="w-[18px] h-[18px]" /></a>}
              </li>
            ))}
            {more("new", data.untouched.length)}
          </ul>
        </section>
      )}

      {data && !!data.idle?.length && (
        <section>
          <h2 className="m-group-label">Gone quiet · {data.idleTotal ?? data.idle.length}</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">
            {data.idle.slice(0, 5).map((l) => (
              <li key={l.id}><Link href={`/crm/leads/${l.id}`} className="flex items-center gap-3 px-3.5 py-3">
                <span className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold ${tone(l.name)}`}>{initials(l.name)}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{l.name}</span><span className="block truncate text-[13px] text-muted-foreground">{l.stage} · quiet since {timeAgo(l.idleSince)}</span></span>
                <ChevronRight className="w-4 h-4 text-muted-foreground/60" />
              </Link></li>
            ))}
          </ul>
        </section>
      )}


      {game}
    </div>
  );
}
