"use client";

import { AnimatedValue } from "@/components/ui/animated-value";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Minus, Table2, BarChart3 } from "lucide-react";

// ── formatting ────────────────────────────────────────────────────────────────
export const fmtInt = (n: number) => Math.round(n).toLocaleString("en-IN");
/** Rupees, compact the way people say them in India: 12K, 3.4L, 1.2Cr. */
export function fmtMoney(n: number) {
  const a = Math.abs(n), s = n < 0 ? "-" : "";
  const t = (v: number, u: string) => `${s}₹${(+v.toFixed(v >= 100 ? 0 : 1)).toString()}${u}`;
  if (a >= 1e7) return t(a / 1e7, "Cr");
  if (a >= 1e5) return t(a / 1e5, "L");
  if (a >= 1e3) return t(a / 1e3, "K");
  return `${s}₹${Math.round(a)}`;
}
const pct = (n: number) => `${n.toFixed(n < 10 && n % 1 ? 1 : 0)}%`;

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceMax(v: number) {
  if (v <= 0) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

// ── card with chart/table switch ──────────────────────────────────────────────
export type TableData = { head: string[]; rows: (string | number)[][] };

export function ChartCard({ title, subtitle, table, right, children, className = "" }: { title: string; subtitle?: string; table?: TableData; right?: ReactNode; children: ReactNode; className?: string }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={`rounded-xl border bg-card p-4 md:p-5 min-w-0 flex flex-col ${className}`}>
      <header className="flex items-start gap-3 mb-3">
        <div className="min-w-0 mr-auto">
          <h2 className="text-sm font-semibold">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
        {right}
        {table && (
          <button onClick={() => setAsTable((v) => !v)} aria-pressed={asTable} aria-label={asTable ? "Show chart" : "Show as table"} title={asTable ? "Show chart" : "Show as table"}
            className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground shrink-0">
            {asTable ? <BarChart3 className="w-4 h-4" /> : <Table2 className="w-4 h-4" />}
          </button>
        )}
      </header>
      {asTable && table ? (
        <div className="overflow-auto max-h-72 -mx-1">
          <table className="w-full text-xs tnum">
            <thead><tr>{table.head.map((h, i) => <th key={h} className={`px-2 py-1.5 font-medium text-muted-foreground border-b ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`px-2 py-1.5 border-b border-border/50 ${j ? "text-right" : "text-left"}`}>{typeof c === "number" ? fmtInt(c) : c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : children}
    </section>
  );
}

export function Empty({ children = "No data in this period yet." }: { children?: ReactNode }) {
  return <div className="flex-1 min-h-32 flex items-center justify-center text-sm text-muted-foreground text-center px-4">{children}</div>;
}

// ── stat tile ─────────────────────────────────────────────────────────────────
export function Delta({ cur, prev, goodWhenUp = true, label }: { cur: number | null; prev: number | null | undefined; goodWhenUp?: boolean; label: string }) {
  if (cur === null || prev === null || prev === undefined) return <span className="text-xs text-muted-foreground">&nbsp;</span>;
  if (prev === 0 && cur === 0) return <span className="text-xs text-muted-foreground inline-flex items-center gap-1"><Minus className="w-3 h-3" /> no change {label}</span>;
  const change = prev === 0 ? null : ((cur - prev) / Math.abs(prev)) * 100;
  const up = cur >= prev;
  const same = cur === prev;
  const good = same ? null : up === goodWhenUp;
  const Icon = same ? Minus : up ? ArrowUp : ArrowDown;
  return (
    <span className="text-xs inline-flex items-center gap-1 text-muted-foreground">
      <Icon className="w-3 h-3" style={{ color: good === null ? undefined : good ? "var(--up)" : "var(--down)" }} />
      <span className="font-medium text-foreground tnum">{change === null ? "new" : pct(Math.abs(change))}</span> {label}
    </span>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const w = 88, h = 28, max = Math.max(...values, 1);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (w - 6) + 3, h - 4 - (v / max) * (h - 8)]);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="shrink-0">
      <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--muted-foreground)" strokeOpacity={0.6} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={4} fill="var(--s1)" stroke="var(--card)" strokeWidth={2} />
    </svg>
  );
}

export function StatTile({ label, value, sub, spark, icon: Icon, tone = "blue" }: { label: string; value: string; sub: ReactNode; spark?: number[]; icon?: React.ElementType; tone?: string }) {
  return (
    <div className="rounded-2xl border bg-card p-4 min-w-0">
      <div className="flex items-center gap-2.5">
        {Icon && <span className={`tile-icon tone-${tone}`}><Icon className="w-[18px] h-[18px]" /></span>}
        <div className="text-[13px] font-medium text-muted-foreground leading-tight">{label}</div>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1 mt-3">
        <div className="text-2xl font-bold tracking-tight leading-tight whitespace-nowrap"><AnimatedValue value={value} /></div>
        {spark && <Sparkline values={spark} />}
      </div>
      <div className="mt-1.5 min-h-4">{sub}</div>
    </div>
  );
}

// ── legend ────────────────────────────────────────────────────────────────────
export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 mb-2 text-xs text-muted-foreground">
      {items.map((i) => <li key={i.label} className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 rounded" style={{ background: i.color, height: 3 }} />{i.label}</li>)}
    </ul>
  );
}

// ── line / area chart ─────────────────────────────────────────────────────────
export type LineSeries = { key: string; label: string; color: string };

export function LineChart({ data, series, height = 220, format = fmtInt }: { data: ({ label: string } & Record<string, number | string>)[]; series: LineSeries[]; height?: number; format?: (n: number) => string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const L = 36, R = 12, T = 8, B = 24;
  const iw = Math.max(10, w - L - R), ih = height - T - B;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0))));
  const x = (i: number) => L + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v: number) => T + ih - (v / max) * ih;
  // Counts get whole numbers only: a quarter of a person means nothing
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max).filter((t) => format !== fmtInt || Number.isInteger(t));
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 64))));
  const path = (k: string) => data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(Number(d[k]) || 0).toFixed(1)}`).join("");
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = (e.clientX - r.left) / r.width;
    setHover(Math.min(data.length - 1, Math.max(0, Math.round(f * (data.length - 1)))));
  };
  return (
    <div ref={ref} className="relative">
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />}
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={series.map((s) => s.label).join(", ") + " over time"} onPointerLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={w - R} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth={1} />
              <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted-foreground)" className="tnum">{t >= 1000 ? `${t / 1000}K` : Number.isInteger(t) ? t : t.toFixed(1)}</text>
            </g>
          ))}
          {data.map((d, i) => i % every === 0 && <text key={i} x={x(i)} y={height - 6} textAnchor={i === data.length - 1 ? "end" : i === 0 ? "start" : "middle"} fontSize={11} fill="var(--muted-foreground)">{d.label}</text>)}
          {series.length === 1 && data.length > 1 && <path d={`${path(series[0].key)}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={series[0].color} fillOpacity={0.1} />}
          {series.map((s) => <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={T + ih} stroke="var(--muted-foreground)" strokeOpacity={0.5} strokeWidth={1} />}
          {(hover !== null ? [hover] : [data.length - 1]).map((i) => series.map((s) => data[i] && <circle key={s.key + i} cx={x(i)} cy={y(Number(data[i][s.key]) || 0)} r={4} fill={s.color} stroke="var(--card)" strokeWidth={2} />))}
          <rect x={L} y={T} width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerDown={onMove} />
        </svg>
      )}
      {hover !== null && data[hover] && (
        <div className="pointer-events-none absolute z-10 rounded-lg border bg-popover text-popover-foreground shadow-lg px-3 py-2 text-xs"
          style={{ left: Math.min(Math.max(x(hover) + 12, 0), Math.max(0, w - 150)), top: series.length > 1 ? 28 : 8 }}>
          <div className="font-medium mb-1">{data[hover].label}</div>
          {series.map((s) => <div key={s.key} className="flex items-center gap-2"><span className="w-2 h-2 rounded-full" style={{ background: s.color }} />{s.label}<span className="ml-auto pl-3 font-medium tnum">{format(Number(data[hover][s.key]) || 0)}</span></div>)}
        </div>
      )}
    </div>
  );
}

// ── columns (single series) ───────────────────────────────────────────────────
export function Columns({ data, color = "var(--s1)", height = 200, format = fmtInt, name }: { data: { label: string; value: number }[]; color?: string; height?: number; format?: (n: number) => string; name: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const L = 40, R = 8, T = 8, B = 24;
  const iw = Math.max(10, w - L - R), ih = height - T - B;
  const max = niceMax(Math.max(1, ...data.map((d) => d.value)));
  const slot = iw / Math.max(1, data.length), bw = Math.min(24, Math.max(3, slot - 4));
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 56))));
  const tick = (t: number) => (name.includes("₹") ? fmtMoney(t) : fmtInt(t));
  return (
    <div ref={ref} className="relative" onPointerLeave={() => setHover(null)}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={name}>
          {[0, 0.5, 1].filter((f) => format !== fmtInt || Number.isInteger(f * max)).map((f) => <g key={f}><line x1={L} x2={w - R} y1={T + ih - f * ih} y2={T + ih - f * ih} stroke="var(--grid)" /><text x={L - 6} y={T + ih - f * ih + 4} textAnchor="end" fontSize={11} fill="var(--muted-foreground)" className="tnum">{tick(f * max)}</text></g>)}
          {data.map((d, i) => {
            const bh = Math.max(d.value > 0 ? 2 : 0, (d.value / max) * ih), bx = L + i * slot + (slot - bw) / 2, by = T + ih - bh, r = Math.min(4, bh, bw / 2);
            return (
              <g key={i} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
                <rect x={L + i * slot} y={T} width={slot} height={ih} fill="transparent" />
                {bh > 0 && <path d={`M${bx},${T + ih}V${by + r}Q${bx},${by} ${bx + r},${by}H${bx + bw - r}Q${bx + bw},${by} ${bx + bw},${by + r}V${T + ih}Z`} fill={color} opacity={hover === null || hover === i ? 1 : 0.55} />}
                {i % every === 0 && <text x={L + i * slot + slot / 2} y={height - 6} textAnchor={i >= data.length - 2 && i % every === 0 && data.length > 4 ? "end" : "middle"} fontSize={11} fill="var(--muted-foreground)">{d.label}</text>}
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && data[hover] && (
        <div className="pointer-events-none absolute z-10 rounded-lg border bg-popover text-popover-foreground shadow-lg px-3 py-2 text-xs" style={{ left: Math.min(Math.max(L + hover * (iw / data.length), 0), Math.max(0, w - 130)), top: 4 }}>
          <div className="font-medium">{data[hover].label}</div>
          <div className="tnum">{format(data[hover].value)}</div>
        </div>
      )}
    </div>
  );
}

// ── horizontal bars ───────────────────────────────────────────────────────────
export type BarRow = { label: string; value: number; display?: string; note?: string; color?: string };

export function HBars({ rows, max, color = "var(--s1)" }: { rows: BarRow[]; max?: number; color?: string }) {
  const m = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="group" title={r.note ? `${r.label} — ${r.note}` : r.label}>
          <div className="flex items-baseline gap-2 text-xs mb-1">
            <span className="truncate mr-auto">{r.label}</span>
            {r.note && <span className="text-muted-foreground shrink-0 hidden sm:inline">{r.note}</span>}
            <span className="font-medium tnum shrink-0">{r.display ?? fmtInt(r.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-r-[4px] rounded-l-none transition-all duration-500" style={{ width: `${Math.max(r.value > 0 ? 1.5 : 0, (r.value / m) * 100)}%`, background: r.color ?? color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ── heatmap: weekday × hour ───────────────────────────────────────────────────
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export function Heatmap({ grid }: { grid: number[][] }) {
  const [tip, setTip] = useState<{ d: number; h: number } | null>(null);
  const max = Math.max(1, ...grid.flat());
  const step = (v: number) => (v === 0 ? 0 : Math.min(5, Math.ceil((v / max) * 5)));
  const hr = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
  return (
    <div className="relative overflow-x-auto" onPointerLeave={() => setTip(null)}>
      <div className="min-w-[420px]">
        {grid.map((row, d) => (
          <div key={d} className="flex items-center gap-[2px] mb-[2px]">
            <span className="w-8 text-[11px] text-muted-foreground shrink-0">{DAYS[d]}</span>
            {row.map((v, h) => {
              const s = step(v);
              return <span key={h} onPointerEnter={() => setTip({ d, h })} onPointerDown={() => setTip({ d, h })} className="flex-1 h-5 rounded-[3px]"
                style={{ background: s ? `var(--q${s})` : "color-mix(in oklab, var(--foreground) 6%, transparent)", outline: tip?.d === d && tip.h === h ? "2px solid var(--foreground)" : undefined, outlineOffset: -1 }} />;
            })}
          </div>
        ))}
        <div className="flex ml-8 text-[11px] text-muted-foreground mt-1">
          {[0, 6, 12, 18].map((h) => <span key={h} style={{ width: "25%" }}>{hr(h)}</span>)}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
        Fewer {[1, 2, 3, 4, 5].map((s) => <span key={s} className="w-4 h-3 rounded-[3px]" style={{ background: `var(--q${s})` }} />)} More
        {tip && <span className="ml-auto text-foreground font-medium tnum">{DAYS[tip.d]} {hr(tip.h)}: {grid[tip.d][tip.h]} {grid[tip.d][tip.h] === 1 ? "lead" : "leads"}</span>}
      </div>
    </div>
  );
}
