"use client";

import { w } from "@/lib/words";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, CheckSquare, Hourglass, MessageCircle, Sparkles, UserX } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { timeAgo } from "./time";
import { useLiveRefresh } from "@/components/layout/use-live-refresh";
import { GamePanel } from "@/components/game/game-panel";
import { formatDue } from "@/components/ui/datetime-field";
import { usePhone } from "@/components/mobile/use-phone";
import { PhoneToday } from "./phone-today";
import { FollowUps } from "@/components/leads/follow-ups";

type L = { id: string; name: string; phone: string | null; company: string | null; stage: string; nextFollowUpAt: string | null; createdAt: string };
type T = { id: string; title: string; dueAt: string | null; leadId: string | null; leadName: string | null };
type C = { id: string; name: string; lastMsg: string | null; lastMsgAt: string | null; leadId: string | null };
type Data = { followUps: L[]; tasks: T[]; untouched: L[]; unread: C[]; unassigned: number; idle?: (L & { idleSince: string })[]; idleTotal?: number; idleDays?: number };

function Card({ icon: Icon, title, count, tone, children }: { icon: React.ComponentType<{ className?: string }>; title: string; count: number; tone: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card min-w-0">
      <h2 className="flex items-center gap-2 px-4 py-3 border-b text-sm font-semibold">
        <Icon className={`w-4 h-4 ${tone}`} /> {title}
        <span className="ml-auto text-xs bg-muted text-muted-foreground px-1.5 py-0.5 rounded-full tabular-nums">{count}</span>
      </h2>
      {count === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground">Nothing here. 🎉</p> : <ul className="divide-y">{children}</ul>}
    </section>
  );
}

export function TodayView() {
  const { user, isAdmin } = useCurrentUser();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [dateLabel, setDateLabel] = useState("");
  const [greeting, setGreeting] = useState("Today");

  const load = useCallback(() => {
    fetch(`/api/today?tz=${-new Date().getTimezoneOffset()}`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error(); setData(await r.json()); const h = new Date().getHours(); setGreeting(h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"); setDateLabel(new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })); setError(""); })
      .catch(() => setError("Could not load your day"));
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(load);

  const phone = usePhone();
  const overdue = (iso: string | null) => !!iso && Date.parse(iso) < Date.now();
  if (phone) return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        {error && <p role="alert" className="px-4 pt-3 text-sm text-red-500">{error}</p>}
        <PhoneToday data={data} greeting={greeting} name={user?.name.split(" ")[0] ?? ""} dateLabel={dateLabel} isAdmin={isAdmin} onChanged={load} game={<GamePanel isAdmin={isAdmin} />} />
      </main>
    </div>
  );
  const row = "flex items-center gap-3 px-4 py-2.5 hover:bg-muted/50 text-sm min-w-0";

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-4 md:p-6 space-y-5">
          <header>
            <h1 className="text-xl font-semibold">{greeting}{user ? `, ${user.name.split(" ")[0]}` : ""} 👋</h1>
            <p className="text-sm text-muted-foreground">{dateLabel ? `${dateLabel} · ` : ""}what needs you right now · press <kbd className="rounded border px-1 text-[11px]">?</kbd> for shortcuts</p>
          </header>
          <GamePanel isAdmin={isAdmin} />
          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
          {!data && !error && <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-40 rounded-xl" />)}</div>}
          <FollowUps onChanged={load} empty={data && !data.followUps.length && !data.tasks.length && !data.unread.length && !data.untouched.length && !data.idle?.length ? (
            <div className="rounded-xl border bg-card px-6 py-8 text-center">
              <p className="text-3xl">🎉</p>
              <p className="mt-2 font-semibold">You&apos;re all caught up</p>
              <p className="text-sm text-muted-foreground mt-1">{w("No follow-ups, tasks or new leads waiting. Add a lead or set a follow-up and it will show up here.")}</p>
            </div>
          ) : null} />
          {data && (
            <div className="grid gap-4 md:grid-cols-2">
              <Card icon={CalendarClock} title="Follow-ups due" count={data.followUps.length} tone="text-indigo-600">
                {data.followUps.map((l) => (
                  <li key={l.id}><Link href={`/crm/leads/${l.id}`} className={row}>
                    <span className="font-medium truncate">{l.name}</span>
                    <span className="text-xs text-muted-foreground truncate">{l.stage}</span>
                    <span className={`ml-auto text-xs shrink-0 ${overdue(l.nextFollowUpAt) ? "text-red-600 font-medium" : "text-muted-foreground"}`}>
                      {overdue(l.nextFollowUpAt) ? `Overdue · ${formatDue(l.nextFollowUpAt!)}` : `Today, ${formatDue(l.nextFollowUpAt!, { withDate: false })}`}
                    </span>
                  </Link></li>
                ))}
              </Card>
              <Card icon={CheckSquare} title="Tasks due" count={data.tasks.length} tone="text-amber-600">
                {data.tasks.map((t) => (
                  <li key={t.id}><Link href={t.leadId ? `/crm/leads/${t.leadId}` : "/crm/tasks"} className={row}>
                    <span className="truncate">{t.title}</span>
                    {t.leadName && <span className="text-xs text-muted-foreground truncate">{t.leadName}</span>}
                    <span className={`ml-auto text-xs shrink-0 ${overdue(t.dueAt) ? "text-red-600 font-medium" : "text-muted-foreground"}`}>{t.dueAt ? formatDue(t.dueAt) : ""}</span>
                  </Link></li>
                ))}
              </Card>
              <Card icon={MessageCircle} title="Unread WhatsApp" count={data.unread.length} tone="text-green-600">
                {data.unread.map((c) => (
                  <li key={c.id}><Link href="/crm/inbox" className={row}>
                    <span className="font-medium truncate">{c.name}</span>
                    <span className="text-xs text-muted-foreground truncate">{c.lastMsg}</span>
                    {c.lastMsgAt && <span className="ml-auto text-xs text-muted-foreground shrink-0">{timeAgo(c.lastMsgAt)}</span>}
                  </Link></li>
                ))}
              </Card>
              <Card icon={Sparkles} title={w("New leads not contacted yet")} count={data.untouched.length} tone="text-sky-600">
                {data.untouched.map((l) => (
                  <li key={l.id}><Link href={`/crm/leads/${l.id}`} className={row}>
                    <span className="font-medium truncate">{l.name}</span>
                    <span className="text-xs text-muted-foreground truncate">{l.phone}</span>
                    <span className="ml-auto text-xs text-muted-foreground shrink-0">{timeAgo(l.createdAt)}</span>
                  </Link></li>
                ))}
              </Card>
              {!!data.idle?.length && (
                <Card icon={Hourglass} title={`Gone quiet (no activity in ${data.idleDays ?? 7}+ days)`} count={data.idleTotal ?? data.idle.length} tone="text-rose-600">
                  {data.idle.map((l) => (
                    <li key={l.id}><Link href={`/crm/leads/${l.id}`} className={row}>
                      <span className="font-medium truncate">{l.name}</span>
                      <span className="text-xs text-muted-foreground truncate">{l.stage}</span>
                      <span className="ml-auto text-xs text-rose-600 shrink-0">Last touched {timeAgo(l.idleSince)}</span>
                    </Link></li>
                  ))}
                  {(data.idleTotal ?? 0) > data.idle.length && <li className="px-4 py-2 text-xs text-muted-foreground">Showing the {data.idle.length} quietest of {data.idleTotal}.</li>}
                </Card>
              )}
              {isAdmin && data.unassigned > 0 && (
                <Link href="/crm/pipeline" className="md:col-span-2 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-4 py-3 text-sm">
                  <UserX className="w-4 h-4 text-amber-600" /> {data.unassigned} open lead{data.unassigned === 1 ? " has" : "s have"} no owner. Team members can&apos;t see them until you assign them.
                </Link>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
