"use client";

/** HR settings: shifts, weekly off, leave, holidays, punch-in rules and workplaces, PF / ESI / professional tax. */
import { useEffect, useState } from "react";
import { LocateFixed, Plus, Trash2, Wifi } from "lucide-react";
import { api, DOW, Field, input, Notice, Page, primary, Toggle, Title, useHrMeta, type Settings } from "./shared";

const uid = () => Math.random().toString(36).slice(2, 8);

export function HrSettings() {
  const { meta } = useHrMeta();
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [finding, setFinding] = useState<number | null>(null);
  useEffect(() => { if (meta && !s) setS(meta.settings); }, [meta, s]);
  if (!s || !meta) return <Page><div className="phone-card h-96 animate-pulse" /></Page>;
  const up = (p: Partial<Settings>) => setS({ ...s, ...p });
  const st = s.statutory;

  async function save() {
    setBusy(true);
    const body = { ...s!, statutory: { ...st, pf: { ...st.pf, capWage: st.pf.capWage / 100 }, esi: { ...st.esi, limit: st.esi.limit / 100 } } };
    const r = await api<{ settings: Settings }>("/api/hr/settings", { method: "PUT", body: JSON.stringify(body) });
    setBusy(false);
    if (r.ok) { setS(r.data.settings); setMsg({ ok: true, text: "Saved" }); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't save" });
  }
  function here(i: number) {
    setFinding(i);
    navigator.geolocation?.getCurrentPosition((p) => { setFinding(null); up({ sites: s!.sites.map((x, j) => (j === i ? { ...x, lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) } : x)) }); },
      () => { setFinding(null); setMsg({ ok: false, text: "Couldn't get your location. Allow location and try again." }); }, { enableHighAccuracy: true, timeout: 10000 });
  }

  return (
    <Page>
      <Title back={{ href: "/hr", label: "HR" }} title="HR settings" />

      <section className="space-y-3">
        <h2 className="m-group-label !p-0">Work hours</h2>
        {s.shifts.map((sh, i) => (
          <div key={sh.id} className="phone-card space-y-3 p-3.5">
            <div className="flex items-center gap-2">
              <input aria-label="Shift name" className={`${input} !h-10 font-semibold`} value={sh.name} onChange={(e) => up({ shifts: s.shifts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              {i > 0 && <button type="button" aria-label="Remove shift" onClick={() => up({ shifts: s.shifts.filter((_, j) => j !== i) })} className="grid size-10 shrink-0 place-items-center text-muted-foreground"><Trash2 className="w-4 h-4" /></button>}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Starts"><input type="time" className={input} value={sh.start} onChange={(e) => up({ shifts: s.shifts.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)) })} /></Field>
              <Field label="Ends"><input type="time" className={input} value={sh.end} onChange={(e) => up({ shifts: s.shifts.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)) })} /></Field>
              <Field label="Late after (min)"><input inputMode="numeric" className={input} value={sh.grace} onChange={(e) => up({ shifts: s.shifts.map((x, j) => (j === i ? { ...x, grace: Number(e.target.value) || 0 } : x)) })} /></Field>
              <Field label="Half day under (h)"><input inputMode="decimal" className={input} value={sh.halfDayHours} onChange={(e) => up({ shifts: s.shifts.map((x, j) => (j === i ? { ...x, halfDayHours: Number(e.target.value) || 4 } : x)) })} /></Field>
            </div>
          </div>
        ))}
        <button type="button" onClick={() => up({ shifts: [...s.shifts, { id: uid(), name: "Night", start: "21:00", end: "06:00", grace: 10, halfDayHours: 4 }] })} className="text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">+ Add a shift</button>
        <Field label="Weekly off (for everyone, unless set on their page)">
          <div className="flex flex-wrap gap-1.5">{DOW.map((d, i) => { const on = s.weeklyOff.includes(i); return <button key={d} type="button" aria-pressed={on} onClick={() => up({ weeklyOff: on ? s.weeklyOff.filter((x) => x !== i) : [...s.weeklyOff, i] })} className={`m-press h-10 w-11 rounded-xl text-sm font-semibold ${on ? "bg-[#0b1b3a] text-white dark:bg-white dark:text-slate-900" : "border border-border/70 bg-card"}`}>{d}</button>; })}</div>
        </Field>
        <Field label="Overtime pay" hint="Per hour, compared to normal pay">
          <div className="flex gap-1.5">{[1, 1.5, 2].map((m) => <button key={m} type="button" aria-pressed={s.otMultiplier === m} onClick={() => up({ otMultiplier: m })} className={`m-press h-10 flex-1 rounded-xl text-sm font-semibold ${s.otMultiplier === m ? "bg-[#0b1b3a] text-white dark:bg-white dark:text-slate-900" : "border border-border/70 bg-card"}`}>{m}×</button>)}</div>
        </Field>
      </section>

      <section className="space-y-3">
        <h2 className="m-group-label !p-0">Punching in</h2>
        <div className="m-list">
          <Toggle on={s.selfie} onChange={(v) => up({ selfie: v })} label="Selfie when punching in" hint="Stops friends punching in for each other" />
          <Toggle on={s.wifiOnly} onChange={(v) => (v && !s.networks.length ? setMsg({ ok: false, text: "Add the office Wi-Fi below first" }) : up({ wifiOnly: v }))} label="Only on the office Wi-Fi" hint="The surest check: punching works only from your office internet, so fake location apps don't help" />
          <Toggle on={s.onSite} onChange={(v) => up({ onSite: v })} label="Only at the workplace (location)" hint="Punching works only near a place below, using the phone's GPS" />
        </div>
        {/* Office internet connections */}
        <div className="phone-card space-y-3 p-3.5">
          <p className="flex items-center gap-2 font-semibold"><Wifi className="w-4 h-4 text-indigo-600" /> Office Wi-Fi</p>
          {s.networks.map((n, i) => (
            <div key={n.id} className="grid grid-cols-[1fr_auto] items-center gap-2">
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Name" className={`${input} !h-10`} value={n.name} onChange={(e) => up({ networks: s.networks.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                <input aria-label="Internet address" className={`${input} !h-10 font-mono !text-sm`} value={n.ip} onChange={(e) => up({ networks: s.networks.map((x, j) => (j === i ? { ...x, ip: e.target.value.trim() } : x)) })} />
              </div>
              <button type="button" aria-label="Remove" onClick={() => { const rest = s.networks.filter((_, j) => j !== i); up({ networks: rest, wifiOnly: rest.length ? s.wifiOnly : false }); }} className="grid size-10 place-items-center text-muted-foreground"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          {meta.here?.ip && !s.networks.some((n) => n.ip === meta.here!.ip) && (
            <button type="button" onClick={() => up({ networks: [...s.networks, { id: uid(), name: s.networks.length ? `Office ${s.networks.length + 1}` : "Office", ip: meta.here!.ip! }] })}
              className="m-press flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-50 text-sm font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
              <Plus className="w-4 h-4" /> Add the Wi-Fi I&apos;m on now <span className="font-mono text-xs opacity-70">{meta.here.ip}</span>
            </button>
          )}
          {meta.here?.office && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">You&apos;re on {meta.here.office} right now.</p>}
          <p className="text-xs text-muted-foreground">Open this page on a phone or computer connected to the office Wi-Fi and tap Add. If your internet provider changes your address (some do after a router restart), staff will be told to connect to office Wi-Fi: add it again from the office. Add each connection if you have two.</p>
        </div>
        {s.sites.map((x, i) => (
          <div key={x.id} className="phone-card space-y-3 p-3.5">
            <div className="flex items-center gap-2">
              <input aria-label="Place name" className={`${input} !h-10 font-semibold`} value={x.name} onChange={(e) => up({ sites: s.sites.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} />
              <button type="button" aria-label="Remove place" onClick={() => up({ sites: s.sites.filter((_, j) => j !== i) })} className="grid size-10 shrink-0 place-items-center text-muted-foreground"><Trash2 className="w-4 h-4" /></button>
            </div>
            <button type="button" onClick={() => here(i)} className="m-press flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-50 text-sm font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
              <LocateFixed className="w-4 h-4" />{finding === i ? "Finding…" : x.lat ? `Set (${x.lat.toFixed(4)}, ${x.lng.toFixed(4)}) · use where I am now` : "Use where I am now"}
            </button>
            <Field label="Allowed distance (metres)"><input inputMode="numeric" className={input} value={x.radius} onChange={(e) => up({ sites: s.sites.map((y, j) => (j === i ? { ...y, radius: Number(e.target.value) || 200 } : y)) })} /></Field>
          </div>
        ))}
        <button type="button" onClick={() => up({ sites: [...s.sites, { id: uid(), name: s.sites.length ? `Branch ${s.sites.length + 1}` : "Main shop", lat: 0, lng: 0, radius: 200 }] })} className="inline-flex items-center gap-1 text-[13px] font-semibold text-indigo-600 dark:text-indigo-400"><Plus className="w-4 h-4" /> Add a workplace</button>
      </section>

      <section className="space-y-3">
        <h2 className="m-group-label !p-0">Leave</h2>
        <div className="phone-card divide-y divide-border/60">
          {s.leaveTypes.map((t, i) => (
            <div key={t.id} className="grid grid-cols-[1fr_5.5rem_auto] items-center gap-2 p-3">
              <input aria-label="Leave name" className={`${input} !h-10`} value={t.name} onChange={(e) => up({ leaveTypes: s.leaveTypes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <input aria-label="Days a year" inputMode="numeric" className={`${input} !h-10`} value={t.perYear} onChange={(e) => up({ leaveTypes: s.leaveTypes.map((x, j) => (j === i ? { ...x, perYear: Number(e.target.value) || 0 } : x)) })} />
              <button type="button" onClick={() => up({ leaveTypes: s.leaveTypes.map((x, j) => (j === i ? { ...x, paid: !x.paid } : x)) })} className={`h-10 rounded-xl px-3 text-xs font-semibold ${t.paid ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"}`}>{t.paid ? "Paid" : "Unpaid"}</button>
            </div>
          ))}
        </div>
        <p className="px-1 text-xs text-muted-foreground">Days a year per person; 0 = no limit. Unpaid leave is cut from salary.</p>
        <button type="button" onClick={() => up({ leaveTypes: [...s.leaveTypes, { id: uid(), name: "Earned leave", perYear: 15, paid: true }] })} className="text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">+ Add a kind of leave</button>
      </section>

      <section className="space-y-3">
        <h2 className="m-group-label !p-0">Holidays</h2>
        {s.holidays.length > 0 && (
          <div className="phone-card divide-y divide-border/60">
            {s.holidays.map((h, i) => (
              <div key={i} className="grid grid-cols-[9.5rem_1fr_auto] items-center gap-2 p-3">
                <input type="date" aria-label="Date" className={`${input} !h-10 !px-2`} value={h.date} onChange={(e) => up({ holidays: s.holidays.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)) })} />
                <input aria-label="Holiday" className={`${input} !h-10`} value={h.name} onChange={(e) => up({ holidays: s.holidays.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                <button type="button" aria-label="Remove" onClick={() => up({ holidays: s.holidays.filter((_, j) => j !== i) })} className="grid size-10 place-items-center text-muted-foreground"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        )}
        <button type="button" onClick={() => up({ holidays: [...s.holidays, { date: new Date().toISOString().slice(0, 10), name: "" }] })} className="text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">+ Add a holiday</button>
      </section>

      <section className="space-y-3">
        <h2 className="m-group-label !p-0">PF, ESI and professional tax</h2>
        <div className="m-list">
          <Toggle on={st.pf.on} onChange={(v) => up({ statutory: { ...st, pf: { ...st.pf, on: v } } })} label="PF" hint={`${st.pf.rate}% from staff + ${st.pf.employerRate}% from you, on basic`} />
          {st.pf.on && <Toggle on={st.pf.capped} onChange={(v) => up({ statutory: { ...st, pf: { ...st.pf, capped: v } } })} label={`Only on basic up to ₹${(st.pf.capWage / 100).toLocaleString("en-IN")}`} hint="The usual PF wage limit" />}
          <Toggle on={st.esi.on} onChange={(v) => up({ statutory: { ...st, esi: { ...st.esi, on: v } } })} label="ESI" hint={`${st.esi.rate}% from staff + ${st.esi.employerRate}% from you, for salaries up to ₹${(st.esi.limit / 100).toLocaleString("en-IN")}`} />
        </div>
        <Field label="Professional tax state" hint="Slabs change from time to time. Check them with your accountant each year.">
          <select className={input} value={st.ptState} onChange={(e) => up({ statutory: { ...st, ptState: e.target.value } })}>{meta.ptStates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </Field>
      </section>

      <div className="sticky bottom-[calc(var(--mobile-nav-h,0px)+12px)] z-10 md:static"><button type="button" disabled={busy} onClick={save} className={`${primary} w-full shadow-lg md:shadow-none`}>{busy ? "Saving…" : "Save settings"}</button></div>
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
