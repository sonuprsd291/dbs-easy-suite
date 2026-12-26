"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, ChevronDown, Circle, FileSpreadsheet } from "lucide-react";
import { guides, type GuideFact } from "@/lib/packs/bottling/guide";
import { Page, PageHead, ROLE_LABEL, api, btnGhost, btnPrimary, card, termsOf, usePlantMeta } from "./shared";

type State = { facts: Partial<Record<GuideFact, boolean>>; ticks: string[] };

/** Getting started: a checklist per plant role, in work order, with the old Excel sheet each step replaces */
export function PlantGuide() {
  const { meta } = usePlantMeta();
  const [st, setSt] = useState<State | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { void api<State>("/api/bottling/guide").then((r) => r.ok && setSt(r.data)); }, []);
  const all = useMemo(() => (meta ? guides(termsOf(meta)).filter((g) => g.role !== "qc" || meta.settings.qc) : []), [meta]);
  if (!meta || !st) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;

  const trainer = meta.role === "owner" || meta.role === "head"; // they teach the others, so they see every guide
  const list = trainer ? all : all.filter((g) => g.role === meta.role);
  const g = list.find((x) => x.role === (pick ?? meta.role)) ?? list[0];
  if (!g) return <Page><PageHead title="Getting started" sub="There is no guide for your role yet." /></Page>;
  const tick = (id: string) => `${g.role}:${id}`;
  const done = (s: (typeof g.steps)[number]) => (s.check ? !!st.facts[s.check as GuideFact] : false) || st.ticks.includes(tick(s.id));
  const count = g.steps.filter(done).length, pct = Math.round((count / g.steps.length) * 100);
  const next = g.steps.find((s) => !done(s));
  const shown = open ?? next?.id ?? null;
  const mark = async (id: string, v: boolean) => { const r = await api<{ ticks: string[] }>("/api/bottling/guide", { method: "POST", body: JSON.stringify({ id: tick(id), done: v }) }); if (r.ok) setSt({ ...st, ticks: r.data.ticks }); };

  return (
    <Page>
      <PageHead title="Getting started" sub="A step-by-step checklist for your work. Steps tick themselves when you've done them." />
      {list.length > 1 && <div role="tablist" aria-label="Guide for" className="flex flex-wrap gap-1.5">
        {list.map((x) => <button key={x.role} role="tab" aria-selected={x.role === g.role} onClick={() => { setPick(x.role); setOpen(null); }}
          className={`h-8 px-3 rounded-full border text-sm ${x.role === g.role ? "bg-indigo-600 text-white border-indigo-600" : "bg-card hover:bg-muted"}`}>{ROLE_LABEL[x.role]}{x.role === meta.role ? " (you)" : ""}</button>)}
      </div>}
      <section className={`${card} p-4 md:p-5 space-y-2`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="font-semibold">{g.title}</h2><p className="text-sm tabular-nums text-muted-foreground">{count} of {g.steps.length} done</p></div>
        <p className="text-sm text-muted-foreground">{g.sub}</p>
        <div className="h-2 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} /></div>
        {!next && <p className="text-sm text-emerald-700 dark:text-emerald-400 font-medium">All done. Come back here any time you need a reminder.</p>}
        {g.role !== meta.role && <p className="text-xs text-muted-foreground">This is the {ROLE_LABEL[g.role]}&apos;s checklist, for training them. Ticks here are only yours.</p>}
      </section>
      <ol className="space-y-2">
        {g.steps.map((s, i) => {
          const ok = done(s), isOpen = shown === s.id;
          return (
            <li key={s.id} className={`${card} overflow-hidden ${s.id === next?.id ? "ring-2 ring-indigo-500/40" : ""}`}>
              <button className="w-full flex items-center gap-3 p-4 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : s.id)}>
                {ok ? <CheckCircle2 className="w-6 h-6 shrink-0 text-emerald-500" aria-label="Done" /> : <Circle className="w-6 h-6 shrink-0 text-muted-foreground/50" aria-label="Not done" />}
                <span className="flex-1 min-w-0"><span className="block text-xs text-muted-foreground">Step {i + 1}{s.id === next?.id ? " · do this next" : ""}</span><span className={`block font-medium ${ok ? "text-muted-foreground" : ""}`}>{s.title}</span></span>
                <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
              </button>
              {isOpen && <div className="px-4 pb-4 space-y-3 sm:pl-13">
                <p className="text-sm">{s.why}</p>
                <ol className="list-decimal pl-5 space-y-1 text-sm">{s.how.map((h) => <li key={h}>{h}</li>)}</ol>
                {s.excel && <p className="inline-flex items-start gap-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 px-2.5 py-1.5 text-xs"><FileSpreadsheet className="w-3.5 h-3.5 mt-px shrink-0" /> In Excel this was: {s.excel}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={s.href} className={btnPrimary}>{s.go} <ArrowRight className="w-4 h-4" /></Link>
                  {s.check
                    ? <span className="text-xs text-muted-foreground">{ok ? "Done. Ticked by itself." : "Ticks by itself once it's done."}</span>
                    : <button className={btnGhost} onClick={() => mark(s.id, !ok)}>{ok ? "Not done yet" : "Mark as done"}</button>}
                </div>
              </div>}
            </li>
          );
        })}
      </ol>
    </Page>
  );
}
