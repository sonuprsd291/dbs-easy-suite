"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Phone, Plus, Search, Wrench, X } from "lucide-react";
import { usePhone } from "@/components/mobile/use-phone";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { ChipRow, PhoneHeader, PhoneSearch } from "@/components/mobile/ui";
import { Sidebar } from "@/components/layout/sidebar";
import { deviceName, isOpen } from "@/lib/packs/repair/shared";
import { aOr, useRepairConfig, DeviceFields, IntakeFields, EMPTY_DRAFT, StatusChip, api, bodyOf, btn, btnPrimary, inp, lbl, rupees, shortDate, useJobs, type JobDraft, type JobView, type Tech } from "./common";
import { SelectField } from "@/components/ui/select-field";

type Filter = string;

/** Repair jobs: every device in the workshop, by status, with search and "Book in". */
export function RepairJobsPage() {
  const { itemLabel: L, statuses } = useRepairConfig(), lc = L.toLowerCase();
  // Opened from Today's workshop numbers: ?status=ready|today|late|waiting, ?tech=none
  const [filter, setFilter] = useState<Filter>(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("status")) || "open");
  const [techFilter, setTechFilter] = useState(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tech")) || "");
  const phone = usePhone();
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const { data, error, reload } = useJobs(`status=all`);
  // Opened from the phone's + button (?new=1): start with the booking form open
  const [booking, setBooking] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("new"));

  const counts = useMemo(() => {
    const c: Record<string, number> = { open: 0, all: 0 };
    for (const j of data?.jobs ?? []) { c.all++; c[j.status] = (c[j.status] ?? 0) + 1; if (isOpen(j.status, statuses)) c.open++; }
    return c;
  }, [data, statuses]);
  const now = Date.now();
  const shown = useMemo(() => {
    const s = dq.trim().toLowerCase();
    const day = new Date().toDateString();
    const isLate = (j: JobView) => !!j.promisedAt && isOpen(j.status, statuses) && j.status !== "ready" && j.status !== "paid" && Date.parse(j.promisedAt) < Date.now();
    return (data?.jobs ?? []).filter((j) => (filter === "all" ? true : filter === "open" ? isOpen(j.status, statuses)
      : filter === "late" ? isLate(j)
      : filter === "today" ? isOpen(j.status, statuses) && !!j.promisedAt && new Date(j.promisedAt).toDateString() === day
      : filter === "waiting" ? j.status === "approval" || j.status === "parts"
      : filter === "unbilled" ? !j.invoiceId && (j.status === "ready" || j.status === "out" || j.status === "delivered")
      : j.status === filter))
      .filter((j) => !techFilter || (techFilter === "none" ? !j.technicianId : j.technicianId === techFilter))
      .filter((j) => !s || [j.code, deviceName(j), j.serial, j.issue, j.customer?.name, j.customer?.phone, j.customer?.company].some((x) => x?.toLowerCase().includes(s)));
  }, [data, filter, techFilter, dq, statuses]);
  const tech = data?.role === "technician";
  usePhoneAction(phone && !tech ? { label: "Book in", icon: Plus, onClick: () => setBooking(true) } : null);
  const special: Record<string, string> = { late: "Late", today: "Due today", waiting: "Approval or parts", unbilled: "Not billed" };

  if (phone) return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto pb-24">
        <PhoneHeader title={tech ? "My jobs" : "Repairs"}>
          <PhoneSearch value={q} onChange={setQ} placeholder={`Job no., ${lc}, serial or phone`} label="Search jobs" />
          <ChipRow label="Status" value={filter} onChange={setFilter} items={[
            ...(special[filter] ? [{ id: filter, label: special[filter], count: shown.length }] : []),
            { id: "open", label: "Open", count: counts.open ?? 0 },
            ...statuses.filter((x) => x.on || counts[x.id]).filter((x) => isOpen(x.id, statuses)).map((x) => ({ id: x.id, label: x.label, count: counts[x.id] ?? 0, color: x.color })),
            { id: "all", label: "Everything", count: counts.all ?? 0 },
          ]} />
          {!tech && data && data.technicians.length > 0 && (
            <ChipRow label="Technician" value={techFilter} onChange={setTechFilter} items={[
              { id: "", label: "Everyone" }, { id: "none", label: "No technician" },
              ...data.technicians.map((t) => ({ id: t.id, label: t.name.split(" ")[0] })),
            ]} />
          )}
        </PhoneHeader>
        <div className="px-4 space-y-2.5">
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {!data ? [0, 1, 2, 3].map((i) => <div key={i} className="phone-card h-28 animate-pulse" />)
            : shown.length === 0 ? (
              <div className="phone-card px-6 py-10 text-center">
                <Wrench className="w-8 h-8 mx-auto text-muted-foreground" />
                <p className="mt-2 font-semibold">{data.jobs.length ? "Nothing here" : tech ? "No jobs given to you yet" : `No ${lc}s booked in yet`}</p>
                {!data.jobs.length && !tech && <p className="mt-1 text-sm text-muted-foreground">Tap Book in to add the first one.</p>}
              </div>
            ) : shown.map((j) => {
              const late = j.promisedAt && isOpen(j.status, statuses) && j.status !== "ready" && j.status !== "paid" && Date.parse(j.promisedAt) < now;
              return (
                <div key={j.id} className="phone-card relative">
                  <Link href={`/crm/repair/${j.id}`} className="m-press block p-3.5 pr-16">
                    <div className="flex items-center gap-2"><StatusChip status={j.status} />{j.urgent && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-600 text-white">URGENT</span>}</div>
                    <p className="mt-1.5 truncate text-[16px] font-semibold">{deviceName(j)}</p>
                    <p className="truncate text-[13px] text-muted-foreground">{j.customer?.name ?? "–"}{j.issue ? ` · ${j.issue}` : ""}</p>
                    <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span className="font-mono">{j.code}</span><span>·</span>
                      <span className={j.technicianName ? "" : "text-amber-600 dark:text-amber-400"}>{j.technicianName ?? "No technician"}</span><span>·</span>
                      <span className={late ? "inline-flex items-center gap-1 font-semibold text-red-600 dark:text-red-400" : ""}>{late && <AlertTriangle className="w-3 h-3" />}{j.promisedAt ? `Promised ${shortDate(j.promisedAt)}` : `In ${shortDate(j.receivedAt)}`}</span>
                    </p>
                  </Link>
                  {j.customer?.phone && <a href={`tel:${j.customer.phone}`} aria-label={`Call ${j.customer.name}`} className="m-press absolute right-3.5 top-3.5 grid size-10 place-items-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300"><Phone className="w-[18px] h-[18px]" /></a>}
                </div>
              );
            })}
        </div>
      </main>
      {booking && data && <BookInDialog techs={data.technicians} onClose={() => setBooking(false)} onDone={() => { setBooking(false); void reload(); }} />}
    </div>
  );

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-6xl mx-auto p-4 md:p-6 space-y-5">
          <header className="flex flex-wrap items-end gap-3">
            <div className="mr-auto">
              <h1 className="text-2xl font-bold">{tech ? "My repair jobs" : "Repair jobs"}</h1>
              <p className="text-sm text-muted-foreground">{tech ? `${L}s given to you. Update the work and status as you go.` : `Every ${lc} in the workshop, from booking in to handing back.`}</p>
            </div>
            {!tech && <button className={btnPrimary} onClick={() => setBooking(true)}><Plus className="w-4 h-4" /> Book in {aOr(lc)} {lc}</button>}
          </header>

          <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 md:mx-0 md:px-0 [scrollbar-width:none]" role="tablist" aria-label="Status">
            {(["open", ...statuses.filter((x) => x.on || counts[x.id]).map((x) => x.id), "all"] as Filter[]).map((f) => {
              const s = statuses.find((x) => x.id === f);
              return (
                <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
                  className={`shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-sm ${filter === f ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted"}`}>
                  {s && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />}
                  {f === "open" ? "All open" : f === "all" ? "Everything" : s?.label}
                  <span className="tabular-nums text-xs opacity-70">{counts[f] ?? 0}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-56">
              <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search job no., ${lc}, serial, customer, phone`} className={`${inp} pl-9`} aria-label="Search jobs" />
            </div>
            {!tech && (
              <SelectField aria-label="Technician" value={techFilter} onChange={(e) => setTechFilter(e.target.value)} className={`${inp} w-auto`}>
                <option value="">All technicians</option><option value="none">Not given yet</option>
                {data?.technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </SelectField>
            )}
          </div>

          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {!data ? <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-16 rounded-xl" />)}</div>
            : shown.length === 0 ? (
              <div className="rounded-2xl border bg-card p-10 text-center">
                <Wrench className="w-8 h-8 mx-auto text-muted-foreground" />
                <p className="mt-2 font-medium">{data.jobs.length ? "No jobs match" : tech ? "No jobs given to you yet" : `No ${lc}s booked in yet`}</p>
                {!data.jobs.length && !tech && <p className="text-sm text-muted-foreground">Book in {aOr(lc)} {lc} from here or from a lead&apos;s Devices tab.</p>}
              </div>
            ) : (
              <ul className="rounded-2xl border bg-card divide-y overflow-hidden">
                {shown.map((j) => {
                  const late = j.promisedAt && isOpen(j.status, statuses) && j.status !== "ready" && j.status !== "paid" && Date.parse(j.promisedAt) < now;
                  return (
                    <li key={j.id}>
                      <Link href={`/crm/repair/${j.id}`} className="grid grid-cols-[1fr_auto] md:grid-cols-[7rem_minmax(0,1.4fr)_minmax(0,1fr)_9rem_8rem] gap-x-4 gap-y-1 items-center px-4 py-3 hover:bg-muted/40">
                        <span className="font-mono text-xs text-muted-foreground order-1 md:order-none">{j.code}</span>
                        <span className="min-w-0 col-span-2 md:col-span-1 order-3 md:order-none">
                          <span className="block font-medium truncate">{deviceName(j)}</span>
                          <span className="block text-xs text-muted-foreground truncate">{j.issue}</span>
                        </span>
                        <span className="min-w-0 col-span-2 md:col-span-1 order-4 md:order-none text-sm">
                          <span className="block truncate">{j.customer?.name ?? "–"}</span>
                          <span className="block text-xs text-muted-foreground truncate">{j.technicianName ?? "No technician yet"}{j.estimate ? ` · ${rupees(j.estimate)}` : ""}</span>
                        </span>
                        <span className="order-2 md:order-none justify-self-end md:justify-self-start"><StatusChip status={j.status} />{j.urgent && <span className="ml-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-red-600 text-white">Urgent</span>}</span>
                        <span className={`hidden md:flex items-center gap-1 text-xs ${late ? "text-red-600 font-medium" : "text-muted-foreground"}`}>
                          {late && <AlertTriangle className="w-3.5 h-3.5" />}{j.promisedAt ? `Promised ${shortDate(j.promisedAt)}` : `In ${shortDate(j.receivedAt)}`}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
        </div>
      </main>
      {booking && data && <BookInDialog techs={data.technicians} onClose={() => setBooking(false)} onDone={() => { setBooking(false); void reload(); }} />}
    </div>
  );
}

/** Front desk: find the customer by phone (or add them), then the device. */
function BookInDialog({ techs, onClose, onDone }: { techs: Tech[]; onClose: () => void; onDone: () => void }) {
  const { itemLabel: L, statuses } = useRepairConfig(), lc = L.toLowerCase();
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [matches, setMatches] = useState<{ id: string; name: string; company: string | null; phone: string | null }[] | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [draft, setDraft] = useState<JobDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (phone.replace(/\D/g, "").length < 7) { setMatches(null); return; }
    const t = setTimeout(async () => {
      const r = await api<{ duplicates: { id: string; name: string; company: string | null; phone: string | null }[] }>("/api/leads/check", { method: "POST", body: JSON.stringify({ phone }) });
      if (r.ok) { setMatches(r.data.duplicates); if (r.data.duplicates.length === 1) setLeadId(r.data.duplicates[0].id); }
    }, 400);
    return () => clearTimeout(t);
  }, [phone]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  async function save() {
    setErr("");
    if (!draft.issue.trim()) { setErr("Describe the problem"); return; }
    let id = leadId;
    setSaving(true);
    if (!id) {
      if (!name.trim()) { setSaving(false); setErr("Enter the customer's name"); return; }
      const r = await api<{ id: string }>("/api/leads", { method: "POST", body: JSON.stringify({ name, phone, source: "manual", force: true }) });
      if (!r.ok) { setSaving(false); setErr(r.error); return; }
      id = r.data.id;
    }
    const r = await api<JobView>("/api/repair/jobs", { method: "POST", body: JSON.stringify({ ...bodyOf(draft), leadId: id }) });
    setSaving(false);
    if (!r.ok) { setErr(r.error); return; }
    onDone(); router.push(`/crm/repair/${r.data.id}`);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 grid place-items-center p-4 overflow-y-auto" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="book-title" className="pop-in w-full max-w-3xl rounded-2xl bg-card shadow-xl my-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-5 py-4 border-b">
          <Wrench className="w-5 h-5 text-indigo-600" /><h2 id="book-title" className="font-semibold mr-auto">Book in {aOr(lc)} {lc}</h2>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="p-5 space-y-5">
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold mb-2">Customer</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="b-phone" className={lbl}>Phone</label><input id="b-phone" autoFocus type="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setLeadId(null); }} placeholder="+91 98765 43210" className={inp} /></div>
              {!leadId && <div><label htmlFor="b-name" className={lbl}>Name (new customer)</label><input id="b-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ravi Sharma" maxLength={120} className={inp} /></div>}
            </div>
            {matches && matches.length > 0 && (
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Existing customer">
                {matches.map((m) => (
                  <button type="button" role="radio" aria-checked={leadId === m.id} key={m.id} onClick={() => setLeadId(leadId === m.id ? null : m.id)}
                    className={`rounded-lg border px-3 py-2 text-left text-sm ${leadId === m.id ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950" : "hover:bg-muted"}`}>
                    <span className="block font-medium">{m.name}</span><span className="block text-xs text-muted-foreground">{[m.company, m.phone].filter(Boolean).join(" · ")}</span>
                  </button>
                ))}
                {leadId && <p className="text-xs text-muted-foreground self-center">Booking in for this customer. Tap again for a new customer.</p>}
              </div>
            )}
            {matches && matches.length === 0 && <p className="text-xs text-muted-foreground">New customer: they&apos;ll be added to the CRM as a lead.</p>}
          </fieldset>
          <fieldset><legend className="text-sm font-semibold mb-2">{L}</legend>
            <DeviceFields v={draft} set={(k, val) => setDraft((d) => ({ ...d, [k]: val }))} techs={techs} idPrefix="b" />
            <details className="rounded-lg border px-3 py-2"><summary className="text-sm font-medium cursor-pointer">Booking and condition</summary><div className="pt-3"><IntakeFields v={draft} set={(k, val) => setDraft((d) => ({ ...d, [k]: val }))} idPrefix="bi" /></div></details>
          </fieldset>
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={btn} onClick={onClose}>Cancel</button>
            <button type="submit" className={btnPrimary} disabled={saving}>{saving && <Loader2 className="w-4 h-4 animate-spin" />} Book in</button>
          </div>
        </form>
      </div>
    </div>
  );
}
