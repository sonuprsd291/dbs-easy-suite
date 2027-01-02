"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Copy, KeyRound, Loader2, Pencil, ShieldAlert, ShieldCheck, Trash2, Users } from "lucide-react";
import { refreshPublicConfig } from "@/components/auth/use-public-config";
import { MODULES } from "@/lib/modules";

type Licence = { id: string; client: string; apps: string[]; expires?: string; domain?: string; users?: number; issued: string; key?: string };
type State = {
  status: "issuer" | "valid" | "grace" | "expired" | "none" | "invalid" | "revoked" | "unverified"; verifyWarning?: string;
  message: string; licence: Licence | null; allowed: string[]; daysLeft: number | null;
  seats: { limit: number | null; used: number }; issuer: boolean; canIssue?: boolean; issued?: Licence[];
};

const SELLABLE = MODULES.filter((m) => !m.core && m.available);
const appName = (id: string) => MODULES.find((m) => m.id === id)?.name.replace(/^DBS Easy ?/, "") ?? id;
const field = "w-full h-9 rounded-lg border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";
const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** Settings → Plan &amp; apps → Licence: the plan this install is on, and (on the issuer's install) issuing licences. */
export function LicenceCard() {
  const [st, setSt] = useState<State | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/system/licence", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setSt(await r.json());
  }, []);
  useEffect(() => {
    void load();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [load]);
  if (!st) return <div id="licence" className="rounded-xl border bg-card p-6"><div className="skeleton h-16 rounded" /></div>;
  if (st.issuer && !st.canIssue) return (
    <div id="licence" className="rounded-xl border bg-card p-6 flex items-start gap-3">
      <ShieldCheck className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
      <div>
        <h2 className="text-base font-semibold">Licence</h2>
        <p className="text-sm text-muted-foreground mt-0.5">This install has every app. Only the Owner can manage licences.</p>
      </div>
    </div>
  );
  return st.issuer ? <IssuerCard st={st} reload={load} /> : <ClientCard st={st} reload={load} />;
}

function ClientCard({ st, reload }: { st: State; reload: () => Promise<void> }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(st.status === "none" || st.status === "invalid");
  const good = st.status === "valid";
  const warn = st.status === "grace" || !!st.verifyWarning || (good && st.daysLeft !== null && st.daysLeft <= 14);
  const bad = st.status === "expired" || st.status === "invalid" || st.status === "revoked" || st.status === "unverified";

  async function save() {
    setBusy(true); setErr("");
    const r = await fetch("/api/system/licence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setErr(j.error ?? "Couldn't save the licence"); return; }
    setKey(""); setOpen(false); await reload(); refreshPublicConfig();
  }

  return (
    <div id="licence" className="rounded-xl border bg-card p-6 space-y-4">
      <div className="flex items-start gap-3">
        {bad ? <ShieldAlert className="w-5 h-5 text-red-500 mt-0.5 shrink-0" /> : warn ? <ShieldAlert className="w-5 h-5 text-amber-500 mt-0.5 shrink-0" /> : good ? <ShieldCheck className="w-5 h-5 text-green-600 mt-0.5 shrink-0" /> : <KeyRound className="w-5 h-5 text-muted-foreground mt-0.5 shrink-0" />}
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Licence{st.licence ? <span className="font-normal text-muted-foreground"> · {st.licence.client}</span> : null}</h2>
          <p className={`text-sm mt-0.5 ${bad ? "text-red-600" : warn ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{good && st.daysLeft !== null && st.daysLeft <= 14 ? `Renews soon: ${st.daysLeft} day${st.daysLeft === 1 ? "" : "s"} left (until ${fmt(st.licence!.expires!)}).` : st.message}</p>
          {st.verifyWarning && <p role="status" className="text-sm mt-1 text-amber-700 dark:text-amber-400">{st.verifyWarning}</p>}
        </div>
      </div>

      <dl className="grid sm:grid-cols-3 gap-3 text-sm">
        <div className="rounded-lg bg-muted/50 px-3 py-2"><dt className="text-xs text-muted-foreground">Apps in your plan</dt>
          <dd className="font-medium">{st.allowed.length ? st.allowed.map(appName).join(", ") : "None"}</dd></div>
        <div className="rounded-lg bg-muted/50 px-3 py-2"><dt className="text-xs text-muted-foreground">Valid until</dt>
          <dd className="font-medium">{st.licence?.expires ? fmt(st.licence.expires) : st.licence ? "No end date" : "–"}</dd></div>
        <div className="rounded-lg bg-muted/50 px-3 py-2"><dt className="text-xs text-muted-foreground">Team members</dt>
          <dd className="font-medium tabular-nums">{st.seats.used}{st.seats.limit !== null ? ` of ${st.seats.limit}` : ""}</dd></div>
      </dl>

      {open ? (
        <div className="space-y-2">
          <label className="block text-sm font-medium" htmlFor="lic-key">Licence key</label>
          <textarea id="lic-key" rows={3} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste the key from Marketing with DBS"
            className="w-full rounded-lg border bg-background px-3 py-2 text-xs font-mono break-all focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <div className="flex gap-2">
            <button onClick={save} disabled={busy || !key.trim()} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save licence</button>
            {st.licence && <button onClick={() => { setOpen(false); setErr(""); }} className="rounded-lg border px-3 py-2 text-sm hover:bg-muted">Cancel</button>}
          </div>
        </div>
      ) : (
        <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm hover:bg-muted"><KeyRound className="w-4 h-4" /> Enter a new licence key</button>
      )}
      <p className="text-xs text-muted-foreground">To add apps, team members or renew, contact Marketing with DBS · contact@marketingwithdbs.com · +91 97110 91832</p>
    </div>
  );
}

function nextYear() {
  const date = new Date();
  date.setFullYear(date.getFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

function IssuerCard({ st, reload }: { st: State; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState<Licence | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const formHeading = useRef<HTMLHeadingElement>(null);
  const issuedHeading = useRef<HTMLHeadingElement>(null);
  const [deleting, setDeleting] = useState<Licence | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [client, setClient] = useState("");
  const [apps, setApps] = useState<string[]>(["crm"]);
  const [expires, setExpires] = useState(nextYear);
  const [noEnd, setNoEnd] = useState(false);
  const [domain, setDomain] = useState("");
  const [users, setUsers] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [made, setMade] = useState<{ key: string; licence: Licence } | null>(null);
  const [copied, setCopied] = useState("");

  function selectForDeletion(licence: Licence | null) {
    setDeleting(licence);
    setDeleteConfirmation("");
    setDeleteError("");
    issuedHeading.current?.focus();
  }

  async function deleteRecord() {
    if (!deleting || deleteConfirmation !== "DELETE") return;
    setBusy(true);
    setDeleteError("");
    try {
      const r = await fetch("/api/system/licence/issue", { method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deleting.id, confirmation: deleteConfirmation }) });
      if (!r.ok) {
        const j = await r.json();
        setDeleteError(j.error ?? "Couldn't delete the licence record");
        if (r.status === 409) await reload();
        return;
      }
      if (editing?.id === deleting.id) loadForm(null);
      if (made?.licence.id === deleting.id) setMade(null);
      await reload();
      selectForDeletion(null);
    } catch {
      setDeleteError("Couldn't confirm the deletion. Refresh the page before trying again.");
    } finally {
      setBusy(false);
    }
  }

  function loadForm(licence: Licence | null) {
    setEditing(licence);
    setConfirmation("");
    setClient(licence?.client ?? "");
    setApps(licence?.apps ?? ["crm"]);
    setExpires(licence?.expires ?? nextYear());
    setNoEnd(licence !== null && !licence.expires);
    setDomain(licence?.domain ?? "");
    setUsers(licence?.users?.toString() ?? "");
    setErr("");
    setMade(null);
    setCopied("");
    formHeading.current?.focus();
  }

  async function issue() {
    setBusy(true);
    setErr("");
    setMade(null);
    try {
      const r = await fetch("/api/system/licence/issue", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client, apps, expires: noEnd ? undefined : expires, domain, users: users ? Number(users) : undefined, editId: editing?.id, confirmation: editing ? confirmation : undefined }) });
      const j = await r.json();
      if (!r.ok) {
        setErr(j.error ?? "Couldn't save the licence");
        if (r.status === 409) await reload();
        return;
      }
      if (editing) loadForm(null);
      setMade(j);
      await reload();
    } catch {
      setErr("Couldn't confirm the save. Refresh the page before trying again.");
    } finally {
      setBusy(false);
    }
  }
  const copy = (k: string, id: string) => navigator.clipboard?.writeText(k).then(() => { setCopied(id); setTimeout(() => setCopied(""), 1500); }).catch(() => {});

  return (
    <div id="licence" className="rounded-xl border bg-card p-6 space-y-5">
      <div className="flex items-start gap-3">
        <BadgeCheck className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
        <div>
          <h2 className="text-base font-semibold">Licences</h2>
          <p className="text-sm text-muted-foreground mt-0.5">This install holds your signing key, so it has every app and can issue licences. A client pastes the key in their Settings → Overview → Licence. Apps not in their licence stay locked, and changing the key breaks its signature.</p>
        </div>
      </div>

      <section className="rounded-lg border p-4 space-y-3">
        <h3 ref={formHeading} tabIndex={-1} className="text-sm font-semibold">{editing ? `Edit licence for ${editing.client}` : "Issue a licence"}</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="space-y-1 text-sm"><span className="font-medium">Client</span><input className={field} value={client} onChange={(e) => setClient(e.target.value)} placeholder="e.g. Acme Traders" maxLength={120} /></label>
          <label className="space-y-1 text-sm"><span className="font-medium">Their web address <span className="font-normal text-muted-foreground">(optional)</span></span><input className={field} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="crm.example.com" /></label>
        </div>
        <div className="space-y-1.5 text-sm">
          <span className="font-medium">Apps</span>
          <div className="flex flex-wrap gap-1.5">
            {SELLABLE.map((m) => { const on = apps.includes(m.id); return (
              <button key={m.id} type="button" aria-pressed={on} onClick={() => setApps(on
                ? apps.filter((a) => a !== m.id && MODULES.find((x) => x.id === a)?.pack?.requires !== m.id) // an app off takes its packs with it
                : [...new Set([...apps, m.id, ...(m.pack ? [m.pack.requires] : [])])])} // a pack brings the app it plugs into
                title={m.pack ? `${m.pack.business} · needs ${appName(m.pack.requires)}` : undefined}
                className={`rounded-full border px-3 py-1 text-xs ${on ? "bg-indigo-600 border-indigo-600 text-white" : "hover:bg-muted"}`}>{appName(m.id)}</button>
            ); })}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="space-y-1"><span className="font-medium block">Valid until</span>
            <input type="date" className={field + " w-44"} value={expires} disabled={noEnd} onChange={(e) => setExpires(e.target.value)} /></label>
          <label className="inline-flex items-center gap-2 pb-2"><input type="checkbox" role="switch" className="switch" checked={noEnd} onChange={(e) => setNoEnd(e.target.checked)} /> No end date</label>
          <label className="space-y-1"><span className="font-medium block">Team members <span className="font-normal text-muted-foreground">(blank = no limit)</span></span>
            <input type="number" min={1} className={field + " w-40"} value={users} onChange={(e) => setUsers(e.target.value)} /></label>
        </div>
        {editing && (
          <label className="block space-y-1 text-sm">
            <span className="block">Type <strong>REPLACE</strong> to confirm generating a new key for this licence.</span>
            <input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} autoComplete="off" spellCheck={false} className={field + " max-w-48"} />
          </label>
        )}
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <div className="flex flex-wrap gap-2">
          <button onClick={issue} disabled={busy || !client.trim() || !apps.length || (!noEnd && !expires) || (!!editing && confirmation !== "REPLACE")} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            {editing ? "Save and generate key" : "Make licence key"}
          </button>
          {editing && <button type="button" onClick={() => loadForm(null)} disabled={busy} className="rounded-lg border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50">Cancel</button>}
        </div>
        {made && (
          <div className="rounded-lg bg-green-500/10 p-3 space-y-2">
            <p className="text-sm font-medium text-green-800 dark:text-green-300">Send this key to {made.licence.client}</p>
            <code className="block text-[11px] break-all rounded bg-background border p-2">{made.key}</code>
            <button onClick={() => copy(made.key, "new")} className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted"><Copy className="w-3 h-3" />{copied === "new" ? "Copied" : "Copy key"}</button>
          </div>
        )}
      </section>

      {(!!st.issued?.length || deleting) && (
        <section className="space-y-2">
          <h3 ref={issuedHeading} tabIndex={-1} className="text-sm font-semibold">Issued</h3>
          {deleting && (
            <div className="rounded-lg border border-red-500/40 p-4 space-y-3">
              <h4 className="text-sm font-semibold">Delete licence record for {deleting.client}</h4>
              <p className="text-sm text-muted-foreground">{deleting.apps.map(appName).join(", ")} · {deleting.expires ? fmt(deleting.expires) : "No end date"}{deleting.domain ? ` · ${deleting.domain}` : ""}</p>
              <p className="text-sm">This revokes the key and removes it from the list. The client’s licensed apps lock on its next successful check. Settings stay available and app data is kept.</p>
              <label className="block space-y-1 text-sm">
                <span className="block">Type <strong>DELETE</strong> to confirm.</span>
                <input value={deleteConfirmation} onChange={(e) => setDeleteConfirmation(e.target.value)} autoComplete="off" spellCheck={false} className={field + " max-w-48"} />
              </label>
              {deleteError && <p role="alert" className="text-sm text-red-600">{deleteError}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={deleteRecord} disabled={busy || deleteConfirmation !== "DELETE"} className="rounded-lg bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50">Delete record</button>
                <button type="button" onClick={() => selectForDeletion(null)} disabled={busy} className="rounded-lg border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50">Cancel</button>
              </div>
            </div>
          )}
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>
                <th className="text-left font-medium px-3 py-2">Client</th><th className="text-left font-medium px-3 py-2">Apps</th>
                <th className="text-left font-medium px-3 py-2">Until</th><th className="text-left font-medium px-3 py-2"><Users className="w-3.5 h-3.5 inline" /></th><th className="px-3 py-2" />
              </tr></thead>
              <tbody>
                {st.issued?.map((l) => {
                  const past = l.expires && Date.parse(`${l.expires}T23:59:59`) < Date.now();
                  return (
                    <tr key={l.id} className="border-t">
                      <td className="px-3 py-2"><span className="font-medium">{l.client}</span>{l.domain && <span className="block text-xs text-muted-foreground">{l.domain}</span>}</td>
                      <td className="px-3 py-2 text-xs">{l.apps.map(appName).join(", ")}</td>
                      <td className={`px-3 py-2 text-xs whitespace-nowrap ${past ? "text-red-600" : ""}`}>{l.expires ? fmt(l.expires) : "No end"}</td>
                      <td className="px-3 py-2 text-xs tabular-nums">{l.users ?? "∞"}</td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex gap-1">
                          <button type="button" onClick={() => loadForm(l)} disabled={busy} aria-label={`Edit licence for ${l.client}, ${l.apps.map(appName).join(", ")}`} className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"><Pencil className="w-3 h-3" />Edit</button>
                          {l.key && <button onClick={() => copy(l.key!, l.id)} className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted"><Copy className="w-3 h-3" />{copied === l.id ? "Copied" : "Key"}</button>}
                          <button type="button" onClick={() => selectForDeletion(l)} disabled={busy} aria-label={`Delete licence for ${l.client}, ${l.apps.map(appName).join(", ")}`} className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs text-red-700 hover:bg-red-500/10 dark:text-red-400 disabled:opacity-50"><Trash2 className="w-3 h-3" />Delete</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Send the new key to the client after editing. Their plan changes when they save the new key.</p>
        </section>
      )}
    </div>
  );
}
