"use client";

/** Every broadcast: what's going out, what went, and what it brought in. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Megaphone, Plus } from "lucide-react";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { api, Empty, fullTime, Metric, Notice, Page, pct, primary, rupees, Title } from "@/components/marketing/shared";
import { NotConnected, people, reach, StatusPill, type Row } from "./shared";

type Month = { broadcasts: number; sent: number; read: number; replied: number; leads: number | null; revenue: number | null };
type Data = { broadcasts: Row[]; connected: boolean; consent: { in: number; out: number }; month: Month };

export function WaBroadcasts() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => { void api<Data>("/api/wa/broadcasts").then((r) => r.ok && setData(r.data)); }, []);
  useEffect(load, [load]);
  const sending = data?.broadcasts.some((b) => b.status === "sending");
  useEffect(() => { const t = setInterval(load, sending ? 5_000 : 30_000); return () => clearInterval(t); }, [load, sending]);
  async function create() {
    const r = await api<{ broadcast: { id: string } }>("/api/wa/broadcasts", { method: "POST", body: "{}" });
    if (r.ok) router.push(`/whatsapp/broadcasts/${r.data.broadcast.id}`); else setMsg({ ok: false, text: r.data.error ?? "Couldn't start one" });
  }
  usePhoneAction({ label: "New broadcast", icon: Plus, onClick: () => void create() });
  const m = data?.month;
  return (
    <Page wide>
      <Title title="Broadcasts" eyebrow="WhatsApp marketing" actions={<button type="button" onClick={create} className={`max-md:hidden ${primary}`}><Plus className="w-4 h-4" /> New broadcast</button>} />
      {data && !data.connected && <NotConnected />}
      {!data ? <div className="phone-card h-40 animate-pulse" /> : !data.broadcasts.length ? (
        <Empty icon={Megaphone} title="No broadcasts yet" text="Send an approved WhatsApp template to a segment, now or at a set time, and see the leads and sales it brings.">
          <button type="button" onClick={create} className={primary}><Plus className="w-4 h-4" /> New broadcast</button>
        </Empty>
      ) : (
        <>
          {m && m.broadcasts > 0 && (
            <section className="space-y-2">
              <h2 className="text-lg font-bold">Last 30 days</h2>
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                <Metric label="Messages sent" value={m.sent.toLocaleString("en-IN")} sub={`${m.broadcasts} broadcast${m.broadcasts === 1 ? "" : "s"}`} />
                <Metric label="Read" value={pct(m.read, m.sent)} sub={`${pct(m.replied, m.sent)} replied`} />
                {m.leads != null && <Metric label="New leads" value={m.leads.toLocaleString("en-IN")} />}
                {m.revenue != null && <Metric label="Payments" value={rupees(m.revenue)} />}
              </div>
            </section>
          )}
          <ul className="space-y-2">
            {data.broadcasts.map((b) => {
              const r = reach(b.stats), gone = b.status !== "draft" && b.status !== "scheduled";
              return (
                <li key={b.id}><Link href={`/whatsapp/broadcasts/${b.id}`} className="phone-card flex flex-wrap items-center gap-x-4 gap-y-2 p-4 hover:bg-muted/60">
                  <span className="min-w-0 flex-1 basis-60">
                    <span className="flex items-center gap-2"><span className="truncate font-semibold">{b.name}</span><StatusPill status={b.status} /></span>
                    <span className="block truncate text-sm text-muted-foreground">{b.to || "No one picked yet"}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {b.status === "scheduled" && b.scheduledAt ? `Goes ${fullTime(b.scheduledAt)}` : b.status === "sending" ? `${(b.stats.total - b.stats.queued).toLocaleString("en-IN")} of ${people(b.stats.total)}` : b.startedAt ? `Sent ${fullTime(b.startedAt)}` : b.note ?? `Made ${fullTime(b.createdAt)}`}{b.by ? ` · ${b.by}` : ""}
                    </span>
                  </span>
                  {gone && (
                    <span className="flex gap-5 text-center text-sm tabular-nums">
                      <Num v={r.sent.toLocaleString("en-IN")} l="sent" /><Num v={pct(r.read, r.sent)} l="read" /><Num v={pct(b.stats.replied, r.sent)} l="replied" />
                      {b.results.revenue != null ? <Num v={rupees(b.results.revenue)} l="payments" /> : b.results.leads != null && <Num v={String(b.results.leads)} l="leads" />}
                    </span>
                  )}
                </Link></li>
              );
            })}
          </ul>
        </>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
const Num = ({ v, l }: { v: string; l: string }) => <span><span className="block font-bold">{v}</span><span className="text-xs text-muted-foreground">{l}</span></span>;
