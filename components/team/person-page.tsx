"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Briefcase, CheckSquare, FileText, Users } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { ASK_FIRST, enabledApps } from "@/lib/apps";
import { AppAccess } from "./team-list";
import { Avatar, RoleBadge, btnGhost, btnPrimary, call, fmtWhen, input, type AppRoles, type Person } from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Detail = { user: Person; stats: { leads: number; openTasks: number; invoices: number }; activity: { id: string; action: string; detail: string | null; createdAt: string }[] };
const TABS = [["profile", "Profile"], ["access", "Access"], ["security", "Security"], ["activity", "Activity"]] as const;
type Tab = (typeof TABS)[number][0];

export function PersonPage({ id }: { id: string }) {
  const [d, setD] = useState<Detail | null>(null);
  const [team, setTeam] = useState<Person[]>([]);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("profile");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [r, t] = await Promise.all([call<Detail>(`/api/users/${id}`), call<Person[]>("/api/users")]);
    if (!r.ok) { setErr(r.data.error ?? "Could not load"); return; }
    setD(r.data);
    if (t.ok && Array.isArray(t.data)) setTeam(t.data);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const h = window.location.hash.slice(1) as Tab;
    if (TABS.some(([k]) => k === h)) setTab(h);
  }, []);
  const pick = (t: Tab) => { setTab(t); setMsg(null); history.replaceState(null, "", `#${t}`); };

  /** PATCH and refresh; returns true when it worked. */
  const save = async (body: Record<string, unknown>, ok: string) => {
    setMsg(null);
    const r = await call<Person>(`/api/users/${id}`, "PATCH", body);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Could not save" }); return false; }
    setMsg({ ok: true, text: ok });
    await load();
    return true;
  };

  if (err) return <div className="p-8"><p role="alert" className="text-sm text-red-500">{err}</p><Link href="/settings/team" className="text-sm text-indigo-600 hover:underline">Back to the team</Link></div>;
  if (!d) return <div className="p-8"><div className="skeleton h-64 rounded-xl max-w-4xl mx-auto" /></div>;
  const p = d.user;

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto w-full p-4 md:p-8 space-y-6">
        <Link href="/settings/team" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Team</Link>

        <header className="flex flex-wrap items-center gap-4">
          <Avatar name={p.name} size={56} />
          <div className="min-w-0 mr-auto">
            <h1 className="text-2xl font-bold flex flex-wrap items-center gap-2">{p.name} <RoleBadge p={p} />
              {!p.active && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">Inactive</span>}</h1>
            <p className="text-sm text-muted-foreground">{[p.title, p.department].filter(Boolean).join(" · ") || p.email}</p>
          </div>
        </header>

        <div role="tablist" aria-label="Person" className="flex gap-1 border-b overflow-x-auto">
          {TABS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => pick(k)}
              className={`px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px ${tab === k ? "border-indigo-600 font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{label}</button>
          ))}
        </div>

        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</p>}

        {tab === "profile" && <ProfileTab p={p} team={team} save={save} />}
        {tab === "access" && <><AccessTab p={p} save={save} /><Ownership p={p} /></>}
        {tab === "security" && <SecurityTab p={p} team={team} save={save} />}
        {tab === "activity" && <ActivityTab d={d} />}
      </div>
    </div>
  );
}

type Save = (body: Record<string, unknown>, ok: string) => Promise<boolean>;
const L = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block space-y-1"><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>
);

function ProfileTab({ p, team, save }: { p: Person; team: Person[]; save: Save }) {
  const [f, setF] = useState({ name: p.name, email: p.email, phone: p.phone ?? "", title: p.title ?? "", department: p.department ?? "", managerId: p.managerId ?? "", joinedOn: p.joinedOn ?? "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <section className="rounded-xl border bg-card p-5 md:p-6 space-y-4">
      <div className="grid sm:grid-cols-2 gap-3">
        <L label="Full name"><input className={input} value={f.name} onChange={set("name")} /></L>
        <L label="Email (they sign in with this)"><input className={input} type="email" value={f.email} onChange={set("email")} /></L>
        <L label="Phone"><input className={input} value={f.phone} onChange={set("phone")} placeholder="+91 …" /></L>
        <L label="Job title"><input className={input} value={f.title} onChange={set("title")} placeholder="Sales executive" /></L>
        <L label="Department"><input className={input} value={f.department} onChange={set("department")} placeholder="Sales" /></L>
        <L label="Reports to">
          <SelectField className={input} value={f.managerId} onChange={set("managerId")}>
            <option value="">Nobody</option>
            {team.filter((x) => x.id !== p.id && x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </SelectField>
        </L>
        <L label="Joined on"><input className={input} type="date" value={f.joinedOn} onChange={set("joinedOn")} /></L>
      </div>
      <button className={btnPrimary} disabled={busy} onClick={async () => { setBusy(true); await save(f, "Profile saved"); setBusy(false); }}>{busy ? "Saving…" : "Save profile"}</button>
    </section>
  );
}

function AccessTab({ p, save }: { p: Person; save: Save }) {
  const { modules } = usePublicConfig();
  const apps = enabledApps(modules);
  const [role, setRole] = useState<"admin" | "user">(p.role);
  const [picked, setPicked] = useState<string[]>(p.apps ?? apps.filter((a) => !ASK_FIRST.includes(a.module)).map((a) => a.module));
  const [roles, setRoles] = useState<AppRoles>(p.appRoles);
  const [busy, setBusy] = useState(false);
  return (
    <section className="rounded-xl border bg-card p-5 md:p-6 space-y-5">
      <div className="space-y-2">
        <p className="text-sm font-medium">Role in the company</p>
        {p.owner ? (
          <p className="text-sm text-muted-foreground"><b className="text-foreground">Owner.</b> Full access to everything. The Owner can&apos;t be demoted, deactivated or deleted; to change that, open another person here and transfer ownership to them.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-2">
            {([["admin", "Admin", "Every app, plus settings and the team"], ["user", "Member", "Only the apps ticked below, with the role you choose"]] as const).map(([v, label, hint]) => (
              <label key={v} className={`rounded-lg border p-3 flex gap-2 cursor-pointer ${role === v ? "border-indigo-500 ring-1 ring-indigo-500" : ""}`}>
                <input type="radio" name="role" checked={role === v} onChange={() => setRole(v)} className="mt-1" />
                <span><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
              </label>
            ))}
          </div>
        )}
      </div>
      {role === "user" && !p.owner && (
        <AppAccess apps={apps} picked={picked} roles={roles}
          onToggle={(m, on) => setPicked((x) => (on ? [...new Set([...x, m])] : x.filter((y) => y !== m)))}
          onRole={(k, v) => setRoles((r) => ({ ...r, [k]: v }))} />
      )}
      {!p.owner && (
        <div className="space-y-2">
          <button className={btnPrimary} disabled={busy} onClick={async () => {
            setBusy(true);
            await save(role === "admin" ? { role } : { role, apps: picked, appRoles: roles }, "Access saved");
            setBusy(false);
          }}>{busy ? "Saving…" : "Save access"}</button>
          {role !== p.role && <p className="text-xs text-muted-foreground">Changing the role signs {p.name.split(" ")[0]} out, so the new access applies straight away.</p>}
        </div>
      )}
    </section>
  );
}

// Defined outside SecurityTab so typing in its inputs doesn't remount them
const Row = ({ title, hint, children }: { title: string; hint: string; children?: React.ReactNode }) => (
  <div className="flex flex-wrap items-center gap-3 py-4 first:pt-0 last:pb-0">
    <div className="mr-auto min-w-0"><p className="text-sm font-medium">{title}</p><p className="text-xs text-muted-foreground">{hint}</p></div>
    {children}
  </div>
);

function SecurityTab({ p, team, save }: { p: Person; team: Person[]; save: Save }) {
  const router = useRouter();
  const { user: me } = useCurrentUser();
  const isMe = me?.id === p.id;
  const [pw, setPw] = useState("");
  const [leaving, setLeaving] = useState<"" | "deactivate" | "delete">("");
  const [moveTo, setMoveTo] = useState("");
  const [err, setErr] = useState("");
  const others = team.filter((x) => x.active && x.id !== p.id);

  async function leave() {
    setErr("");
    if (leaving === "deactivate") { if (await save({ active: false, reassignTo: moveTo }, `${p.name} deactivated`)) setLeaving(""); return; }
    const r = await call(`/api/users/${p.id}?reassignTo=${encodeURIComponent(moveTo)}`, "DELETE");
    if (!r.ok) { setErr((r.data as { error?: string }).error ?? "Could not delete"); return; }
    router.push("/settings/team");
  }

  return (
    <section className="rounded-xl border bg-card p-5 md:p-6 divide-y">
      <Row title="Reset password" hint="Give them a temporary password; they're signed out everywhere.">
        <div className="flex gap-2">
          <input className={input + " w-52"} placeholder="New password (min 8)" value={pw} onChange={(e) => setPw(e.target.value)} />
          <button className={btnGhost} disabled={pw.length < 8} onClick={async () => { if (await save({ password: pw }, `Password reset for ${p.name}. Share it with them.`)) setPw(""); }}>Reset</button>
        </div>
      </Row>
      <Row title="Two-step sign-in" hint={p.totpEnabled ? "On. Reset it if they lost their phone." : "Off. They can turn it on from their own account page."}>
        {p.totpEnabled && !isMe && <button className={btnGhost} onClick={() => save({ resetTotp: true }, "Two-step sign-in reset")}>Reset two-step</button>}
      </Row>
      <Row title="Sign out everywhere" hint="Ends their sessions on every phone and computer.">
        <button className={btnGhost} disabled={isMe} onClick={() => save({ signOut: true }, `${p.name} has been signed out everywhere`)}>Sign out</button>
      </Row>
      {!p.owner && !isMe && (
        <Row title={p.active ? "Deactivate or delete" : "Reactivate"} hint={p.active ? "Deactivating keeps their history; deleting removes the account." : "Let them sign in again."}>
          {p.active ? (
            <div className="flex gap-2">
              <button className={btnGhost} onClick={() => { setMoveTo(""); setLeaving("deactivate"); }}>Deactivate</button>
              <button className={btnGhost + " text-red-600"} onClick={() => { setMoveTo(""); setLeaving("delete"); }}>Delete</button>
            </div>
          ) : <button className={btnGhost} onClick={() => save({ active: true }, `${p.name} reactivated`)}>Reactivate</button>}
        </Row>
      )}
      {leaving && (
        <div role="dialog" aria-label="Move leads" className="pt-4 space-y-3">
          <p className="text-sm font-medium">{leaving === "delete" ? `Delete ${p.name}?` : `Deactivate ${p.name}?`} Who should get their leads?</p>
          <SelectField className={input + " max-w-xs"} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
            <option value="">Nobody (leave unassigned)</option>
            {others.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </SelectField>
          {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
          <div className="flex gap-2">
            <button className={leaving === "delete" ? `${btnPrimary} bg-red-600 hover:bg-red-700` : btnPrimary} onClick={leave}>{leaving === "delete" ? "Delete account" : "Deactivate"}</button>
            <button className={btnGhost} onClick={() => setLeaving("")}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

function ActivityTab({ d }: { d: Detail }) {
  const tiles = [
    { icon: Users, label: "Leads assigned", value: d.stats.leads },
    { icon: CheckSquare, label: "Open tasks", value: d.stats.openTasks },
    { icon: FileText, label: "Quotes & invoices made", value: d.stats.invoices },
  ];
  return (
    <div className="space-y-5">
      <div className="grid sm:grid-cols-3 gap-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border bg-card p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5"><t.icon className="w-3.5 h-3.5" /> {t.label}</p>
            <p className="text-xl font-semibold tabular-nums mt-1">{t.value}</p>
          </div>
        ))}
      </div>
      <section className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span className="text-muted-foreground">Last sign-in <b className="text-foreground font-medium">{fmtWhen(d.user.lastLoginAt)}</b></span>
          <span className="text-muted-foreground">Added <b className="text-foreground font-medium">{fmtWhen(d.user.createdAt)}</b></span>
        </div>
        <h2 className="font-semibold flex items-center gap-2"><Briefcase className="w-4 h-4" /> Recent actions</h2>
        {d.activity.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recorded yet.</p> : (
          <ul className="divide-y text-sm">
            {d.activity.map((a) => (
              <li key={a.id} className="py-2 flex flex-wrap gap-x-3">
                <span className="font-medium">{a.action.replace(/[._]/g, " ")}</span>
                <span className="text-muted-foreground min-w-0 break-words flex-1">{a.detail}</span>
                <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">{fmtWhen(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** The Owner hands ownership to this person (confirmed with the Owner's password) */
function Ownership({ p }: { p: Person }) {
  const { user } = useCurrentUser();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!user?.owner || p.owner) return null;
  const first = p.name.split(" ")[0];
  async function transfer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const r = await fetch(`/api/users/${p.id}/transfer-ownership`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't transfer ownership"); return; }
    location.reload();
  }
  return (
    <section className="rounded-xl border border-amber-300/70 dark:border-amber-800 bg-card p-5 md:p-6 space-y-3 mt-4">
      <div>
        <p className="text-sm font-medium">Transfer ownership</p>
        <p className="text-sm text-muted-foreground">Make {p.name} the Owner of this workspace. {first} gets full access to everything and can&apos;t be demoted or removed; you stay an admin. Only {first} can hand it back.</p>
      </div>
      {!p.active ? <p className="text-sm text-muted-foreground">Reactivate {first} first.</p> : !open ? (
        <button className={btnGhost} onClick={() => setOpen(true)}>Make {first} the Owner</button>
      ) : (
        <form onSubmit={transfer} className="flex flex-wrap items-end gap-2">
          <label className="block"><span className="block text-xs text-muted-foreground mb-1">Your password, to confirm</span>
            <input type="password" autoComplete="current-password" autoFocus className={input} value={pw} onChange={(e) => setPw(e.target.value)} /></label>
          <button className={btnPrimary + " !bg-amber-600 hover:!bg-amber-700"} disabled={busy || !pw}>{busy ? "Transferring…" : `Transfer to ${first}`}</button>
          <button type="button" className={btnGhost} onClick={() => { setOpen(false); setPw(""); setErr(""); }}>Cancel</button>
          {err && <p role="alert" className="basis-full text-sm text-red-600">{err}</p>}
        </form>
      )}
    </section>
  );
}
