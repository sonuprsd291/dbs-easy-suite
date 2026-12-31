"use client";

/** Automated messages: series that start by themselves and stop when the person replies. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Workflow } from "lucide-react";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { api, Empty, ghost, Notice, Page, pct, pill, primary, rupees, Title, type Results } from "@/components/marketing/shared";
import type { Handoff, HandoffTo } from "@/components/marketing/handoff";
import { NotConnected, reach, type Stats } from "./shared";

export type TriggerType = "manual" | "lead_created" | "lead_stage" | "contact_label" | "invoice_sent" | "invoice_overdue" | "opted_in" | "button";
export type Trigger = { type: TriggerType; value?: string | null };
export type Branch = { text: string; do: "goto" | "stop" | "sequence"; to?: string };
export type Step = { id: string; wait: number; unit: "minutes" | "hours" | "days"; template: { name: string; language: string; params: string[] }; buttons: Branch[]; end: boolean };
export type Sequence = { id: string; name: string; note: string | null; trigger: Trigger; steps: Step[]; stopOnReply: boolean; optedInOnly: boolean; active: boolean; handoff: Handoff | null };
export type Counts = { active: number; done: number; stopped: number; failed: number };
export type Row = Sequence & { people: Counts; stats: Stats; results: Results };
export type Meta = { sequences: Row[]; connected: boolean; crm: boolean; billing: boolean; stages: { id: string; name: string }[]; labels: string[]; handoffTo: HandoffTo };

export const TRIGGER_LABEL: Record<TriggerType, string> = {
  manual: "Only when I add people", lead_created: "A new lead comes into the CRM", lead_stage: "A lead moves to a pipeline stage", contact_label: "A contact gets a label",
  invoice_sent: "An invoice is sent", invoice_overdue: "An invoice becomes overdue", opted_in: "Someone opts in to WhatsApp messages", button: "Someone taps a button in a broadcast",
};
const describe = (t: Trigger, m: Meta) => t.type === "lead_stage" ? `A lead moves to ${m.stages.find((s) => s.id === t.value)?.name ?? "a stage"}` : t.type === "contact_label" ? `A contact is labelled ${t.value ?? ""}` : t.type === "button" ? `Someone taps “${t.value ?? ""}”` : TRIGGER_LABEL[t.type];
export const newStep = (wait: number, unit: Step["unit"] = "days"): Step => ({ id: Math.random().toString(36).slice(2, 12), wait, unit, template: { name: "", language: "en", params: [] }, buttons: [], end: false });

const START: { name: string; type: TriggerType; waits: [number, Step["unit"]][]; needs?: "crm" | "billing" }[] = [
  { name: "Welcome new leads", type: "lead_created", waits: [[5, "minutes"], [2, "days"]], needs: "crm" },
  { name: "Overdue invoice reminders", type: "invoice_overdue", waits: [[0, "days"], [5, "days"]], needs: "billing" },
  { name: "Follow up a tapped button", type: "button", waits: [[0, "minutes"]] },
];

export function WaSequencesPage() {
  const router = useRouter();
  const [data, setData] = useState<Meta | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => { void api<Meta>("/api/wa/sequences").then((r) => r.ok && setData(r.data)); }, []);
  useEffect(load, [load]);
  async function create(p?: (typeof START)[number]) {
    const body = { name: p?.name ?? "New automated messages", trigger: { type: p?.type ?? "manual" }, steps: p ? p.waits.map(([w, u]) => newStep(w, u)) : [newStep(0)] };
    const r = await api<{ sequence: { id: string } }>("/api/wa/sequences", { method: "POST", body: JSON.stringify(body) });
    if (r.ok) router.push(`/whatsapp/sequences/${r.data.sequence.id}`); else setMsg({ ok: false, text: r.data.error ?? "Couldn't make it" });
  }
  usePhoneAction({ label: "New", icon: Plus, onClick: () => void create() });
  const ready = START.filter((p) => !p.needs || data?.[p.needs]);
  return (
    <Page wide>
      <Title title="Automated messages" eyebrow="WhatsApp marketing" actions={<button type="button" onClick={() => create()} className={`max-md:hidden ${primary}`}><Plus className="w-4 h-4" /> New</button>} />
      <p className="text-sm text-muted-foreground">Messages that go out by themselves, spaced over days. They can answer the buttons people tap, and stop when someone replies.</p>
      {data && !data.connected && <NotConnected />}
      {!data ? <div className="phone-card h-40 animate-pulse" /> : !data.sequences.length ? (
        <Empty icon={Workflow} title="Nothing automated yet" text="Start with one of these, or build your own. Nothing goes until you switch it on.">
          <div className="flex flex-wrap justify-center gap-2">{ready.map((p) => <button key={p.name} type="button" onClick={() => create(p)} className={ghost}>{p.name}</button>)}<button type="button" onClick={() => create()} className={primary}><Plus className="w-4 h-4" /> Blank</button></div>
        </Empty>
      ) : (
        <>
          <ul className="space-y-2">
            {data.sequences.map((s) => {
              const r = reach(s.stats);
              return (
                <li key={s.id}><Link href={`/whatsapp/sequences/${s.id}`} className="phone-card flex flex-wrap items-center gap-x-4 gap-y-2 p-4 hover:bg-muted/60">
                  <span className="min-w-0 flex-1 basis-60">
                    <span className="flex items-center gap-2"><span className="truncate font-semibold">{s.name}</span><OnPill on={s.active} /></span>
                    <span className="block truncate text-sm text-muted-foreground">{describe(s.trigger, data)} · {s.steps.length} message{s.steps.length === 1 ? "" : "s"}</span>
                    {s.note && <span className="block text-xs text-amber-700 dark:text-amber-400">{s.note}</span>}
                  </span>
                  <span className="flex gap-5 text-center text-sm tabular-nums">
                    <Num v={s.people.active.toLocaleString("en-IN")} l="in progress" /><Num v={r.sent.toLocaleString("en-IN")} l="sent" /><Num v={pct(s.stats.replied, r.sent)} l="replied" />
                    {s.results.revenue != null ? <Num v={rupees(s.results.revenue)} l="payments" /> : s.results.leads != null && <Num v={String(s.results.leads)} l="leads" />}
                  </span>
                </Link></li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"><span className="text-muted-foreground">Ready-made:</span>{ready.map((p) => <button key={p.name} type="button" onClick={() => create(p)} className="font-semibold text-indigo-600">{p.name}</button>)}</div>
        </>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
export const OnPill = ({ on }: { on: boolean }) => <span className={`${pill} shrink-0 ${on ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>{on ? "On" : "Off"}</span>;
const Num = ({ v, l }: { v: string; l: string }) => <span><span className="block font-bold">{v}</span><span className="text-xs text-muted-foreground">{l}</span></span>;
