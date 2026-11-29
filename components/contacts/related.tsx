"use client";

import Link from "next/link";
import { Briefcase, FileText, FolderKanban } from "lucide-react";
import { card, fmtDate, rupees, type Deal, type Invoices, type Proj } from "./shared";

function Section({ icon: Icon, title, count, action, children }: { icon: typeof Briefcase; title: string; count: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className={card}>
      <div className="flex items-center gap-2 px-4 py-3 border-b">
        <Icon className="w-4 h-4 text-muted-foreground" /><h2 className="text-sm font-semibold mr-auto">{title} <span className="text-muted-foreground font-normal tabular-nums">{count}</span></h2>{action}
      </div>
      {children}
    </section>
  );
}
const Empty = ({ text }: { text: string }) => <p className="px-4 py-6 text-sm text-muted-foreground text-center">{text}</p>;
const STATUS_TONE: Record<string, string> = { paid: "text-green-700 dark:text-green-400", overdue: "text-red-600", accepted: "text-green-700 dark:text-green-400", declined: "text-red-600", draft: "text-muted-foreground" };

/** Summary tiles across apps */
export function Totals({ deals, invoices, projects }: { deals: Deal[] | null; invoices: Invoices; projects: Proj[] | null }) {
  const open = (deals ?? []).filter((d) => d.stageType !== "won" && d.stageType !== "lost");
  const won = (deals ?? []).filter((d) => d.stageType === "won");
  const tiles = [
    deals && { l: "Open deals", v: String(open.length), s: open.length ? rupees(open.reduce((s, d) => s + d.value * 100, 0)) : "" },
    deals && { l: "Won", v: String(won.length), s: won.length ? rupees(won.reduce((s, d) => s + d.value * 100, 0)) : "" },
    invoices && { l: "Billed", v: rupees(invoices.billed), s: "" },
    invoices && { l: "Balance due", v: rupees(invoices.due), s: "", warn: invoices.due > 0 },
    projects && { l: "Projects", v: String(projects.length), s: projects.filter((p) => p.status === "active").length ? `${projects.filter((p) => p.status === "active").length} active` : "" },
  ].filter(Boolean) as { l: string; v: string; s: string; warn?: boolean }[];
  if (!tiles.length) return null;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
      {tiles.map((t) => <div key={t.l} className={`${card} px-3 py-2.5`}><p className="text-xs text-muted-foreground">{t.l}</p><p className={`text-lg font-semibold tabular-nums ${t.warn ? "text-amber-700 dark:text-amber-400" : ""}`}>{t.v}</p>{t.s && <p className="text-xs text-muted-foreground tabular-nums">{t.s}</p>}</div>)}
    </div>
  );
}

export function DealsSection({ deals }: { deals: Deal[] }) {
  return (
    <Section icon={Briefcase} title="Deals" count={deals.length}>
      {deals.length === 0 ? <Empty text="No deals yet." /> : (
        <ul className="divide-y">{deals.map((l) => (
          <li key={l.id}><Link href={`/crm/leads/${l.id}`} className="flex items-center gap-2.5 px-4 py-2.5 text-sm hover:bg-muted/40">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: l.stageColor }} />
            <span className="truncate flex-1 min-w-0">{l.name}</span>
            <span className="text-xs text-muted-foreground shrink-0">{l.stage}</span>
            {l.value > 0 && <span className="text-xs tabular-nums shrink-0">{rupees(l.value * 100)}</span>}
            <span className="text-xs text-muted-foreground shrink-0 hidden sm:inline">{fmtDate(l.createdAt)}</span>
          </Link></li>
        ))}</ul>
      )}
    </Section>
  );
}

export function InvoicesSection({ invoices, newHref }: { invoices: NonNullable<Invoices>; newHref: string }) {
  return (
    <Section icon={FileText} title="Quotes & invoices" count={invoices.list.length}
      action={<span className="flex gap-3 text-xs"><Link className="text-indigo-600 hover:underline" href={`${newHref}&type=quote`}>New quote</Link><Link className="text-indigo-600 hover:underline" href={newHref}>New invoice</Link></span>}>
      {invoices.list.length === 0 ? <Empty text="No quotes or invoices yet." /> : (
        <ul className="divide-y">{invoices.list.slice(0, 50).map((d) => (
          <li key={d.id}><Link href={`/invoicing/invoices/${d.id}`} className="flex items-center gap-2.5 px-4 py-2.5 text-sm hover:bg-muted/40">
            <span className="text-[10px] uppercase tracking-wide rounded bg-muted px-1.5 py-0.5 shrink-0">{d.type === "quote" ? "Quote" : "Invoice"}</span>
            <span className="font-medium shrink-0">{d.number}</span>
            <span className={`text-xs capitalize mr-auto ${STATUS_TONE[d.status] ?? "text-muted-foreground"}`}>{d.status.replace(/_/g, " ")}</span>
            <span className="text-xs text-muted-foreground hidden sm:inline">{fmtDate(d.issueDate)}</span>
            <span className="tabular-nums shrink-0">{rupees(d.total)}</span>
            {d.type === "invoice" && d.total > d.paid && d.status !== "draft" && d.status !== "void" && <span className="text-xs text-amber-700 dark:text-amber-400 tabular-nums shrink-0">{rupees(d.total - d.paid)} due</span>}
          </Link></li>
        ))}</ul>
      )}
    </Section>
  );
}

export function ProjectsSection({ projects }: { projects: Proj[] }) {
  return (
    <Section icon={FolderKanban} title="Projects" count={projects.length}>
      {projects.length === 0 ? <Empty text="No projects yet." /> : (
        <ul className="divide-y">{projects.map((p) => (
          <li key={p.id}><Link href={`/projects/p/${p.id}`} className="flex items-center gap-2.5 px-4 py-2.5 text-sm hover:bg-muted/40">
            <span className="truncate flex-1 min-w-0">{p.name}</span>
            <span className="text-xs text-muted-foreground capitalize shrink-0">{p.status.replace(/_/g, " ")}</span>
            <span className="text-xs text-muted-foreground tabular-nums shrink-0">{p.doneCount}/{p.taskCount} tasks</span>
            {p.dueDate && <span className="text-xs text-muted-foreground shrink-0 hidden sm:inline">due {fmtDate(p.dueDate)}</span>}
          </Link></li>
        ))}</ul>
      )}
    </Section>
  );
}
