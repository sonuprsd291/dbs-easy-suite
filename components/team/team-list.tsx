"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, Plus, Search, X } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { enabledApps } from "@/lib/apps";
import { RowsSkeleton } from "@/components/ui/skeletons";
import { APP_ROLES, Avatar, RoleBadge, appRoleLabel, btnPrimary, call, fmtWhen, hasApp, input, roleLabel, type AppRoles, type Person } from "./shared";
import { SelectField } from "@/components/ui/select-field";

export function TeamList() {
  const router = useRouter();
  const { modules } = usePublicConfig();
  const apps = enabledApps(modules);
  const [rows, setRows] = useState<Person[] | null>(null);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("all");
  const [app, setApp] = useState("all");
  const [status, setStatus] = useState("active");
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await call<Person[]>("/api/users");
    setRows(r.ok && Array.isArray(r.data) ? r.data : []);
    if (!r.ok) setMsg({ ok: false, text: r.data.error ?? "Could not load the team" });
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => (rows ?? []).filter((p) => {
    const t = q.trim().toLowerCase();
    if (t && ![p.name, p.email, p.title, p.department].some((v) => (v ?? "").toLowerCase().includes(t))) return false;
    if (role !== "all" && roleLabel(p).toLowerCase() !== role) return false;
    if (app !== "all" && !hasApp(p, app)) return false;
    if (status !== "all" && (status === "active") !== p.active) return false;
    return true;
  }), [rows, q, role, app, status]);

  const sel = "px-2.5 py-2 rounded-lg border bg-background text-sm";

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto w-full p-4 md:p-8 space-y-6">
        <Link href="/settings" data-standalone className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Settings</Link>
        <div className="flex flex-wrap items-end gap-3">
          <div className="mr-auto">
            <h1 className="text-2xl font-bold">Team</h1>
            <p className="text-sm text-muted-foreground">Everyone in your company, what they can open and what they can do there.</p>
          </div>
          <button className={btnPrimary} onClick={() => setAdding((a) => !a)}>{adding ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {adding ? "Close" : "Add member"}</button>
        </div>

        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</p>}

        {adding && <AddMember apps={apps} onDone={(p) => { setAdding(false); setMsg({ ok: true, text: `${p.name} added. Share their email and temporary password with them.` }); load(); }} />}

        <div className="flex flex-wrap gap-2">
          <label className="relative flex-1 min-w-[200px]">
            <span className="sr-only">Search the team</span>
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input aria-label="Search name, email, title or department" className={input + " pl-9"} placeholder="Search name, email, title or department" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <SelectField aria-label="Role" className={sel} value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="all">All roles</option><option value="owner">Owner</option><option value="admin">Admin</option><option value="member">Member</option>
          </SelectField>
          {apps.length > 1 && (
            <SelectField aria-label="App" className={sel} value={app} onChange={(e) => setApp(e.target.value)}>
              <option value="all">All apps</option>
              {apps.map((a) => <option key={a.id} value={a.module}>{a.short}</option>)}
            </SelectField>
          )}
          <SelectField aria-label="Status" className={sel} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">Everyone</option>
          </SelectField>
        </div>

        <div className="rounded-xl border bg-card overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead className="text-left text-muted-foreground border-b">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Apps</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Last sign-in</th>
              </tr>
            </thead>
            <tbody>
              {rows === null && <tr><td colSpan={5} className="px-4 py-4"><RowsSkeleton rows={3} /></td></tr>}
              {rows !== null && shown.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">Nobody matches these filters.</td></tr>}
              {shown.map((p) => (
                <tr key={p.id} onClick={() => router.push(`/settings/team/${p.id}`)} className="border-b last:border-0 cursor-pointer hover:bg-muted/50">
                  <td className="px-4 py-3">
                    <Link href={`/settings/team/${p.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-3 min-w-0">
                      <Avatar name={p.name} />
                      <span className="min-w-0">
                        <span className="block font-medium truncate">{p.name}</span>
                        <span className="block text-xs text-muted-foreground truncate">{[p.title, p.department].filter(Boolean).join(" · ") || p.email}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3"><RoleBadge p={p} /></td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {apps.filter((a) => hasApp(p, a.module)).map((a) => (
                        <span key={a.id} className="rounded-md border px-1.5 py-0.5 text-xs whitespace-nowrap">{a.short} · {appRoleLabel(a.module, p)}</span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${p.active ? "bg-green-500/15 text-green-700 dark:text-green-300" : "bg-muted text-muted-foreground"}`}>{p.active ? "Active" : "Inactive"}</span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground whitespace-nowrap tabular-nums">{fmtWhen(p.lastLoginAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function AddMember({ apps, onDone }: { apps: ReturnType<typeof enabledApps>; onDone: (p: Person) => void }) {
  const defaultApps = apps.some((a) => a.module === "crm") ? ["crm"] : apps.map((a) => a.module);
  const [f, setF] = useState({ name: "", email: "", password: "", role: "user" as "admin" | "user", title: "", department: "" });
  const [picked, setPicked] = useState<string[]>(defaultApps);
  const [roles, setRoles] = useState<AppRoles>({ crm: "sales", invoice: "sales", projects: "member", accounts: "staff" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const r = await call<Person>("/api/users", "POST", { ...f, apps: picked, appRoles: roles });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Could not add them"); return; }
    onDone(r.data);
  }

  return (
    <form onSubmit={submit} className="rounded-xl border bg-card p-5 md:p-6 space-y-4">
      <h2 className="text-base font-semibold">Add a team member</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <input className={input} placeholder="Full name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className={input} placeholder="Email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input className={input} placeholder="Temporary password (min 8)" type="text" minLength={8} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <SelectField aria-label="Role" className={input} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as "admin" | "user" })}>
          <option value="user">Member: uses the apps ticked below</option>
          <option value="admin">Admin: every app, settings and team</option>
        </SelectField>
        <input className={input} placeholder="Job title (optional)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <input className={input} placeholder="Department (optional)" value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })} />
      </div>
      {f.role === "user" && (
        <AppAccess apps={apps} picked={picked} roles={roles}
          onToggle={(m, on) => setPicked((x) => (on ? [...new Set([...x, m])] : x.filter((y) => y !== m)))}
          onRole={(k, v) => setRoles((r) => ({ ...r, [k]: v }))} />
      )}
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      <button disabled={busy} className={btnPrimary}>{busy ? "Adding…" : "Add member"}</button>
    </form>
  );
}

/** Tick an app to give access, then choose their role inside it. Used by Add member and the person page. */
export function AppAccess({ apps, picked, roles, onToggle, onRole }: {
  apps: ReturnType<typeof enabledApps>; picked: string[]; roles: AppRoles;
  onToggle: (module: string, on: boolean) => void; onRole: (key: keyof AppRoles, value: string) => void;
}) {
  // Roles that come with an industry pack only show while the pack is on
  const { modules, features } = usePublicConfig();
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium mb-1">Apps and what they can do there</legend>
      {apps.map((a) => {
        const def = APP_ROLES[a.module];
        const on = picked.includes(a.module);
        const cur = def ? (roles[def.key] ?? (def.key === "projects" || def.key === "hr" || def.key === "email" || def.key === "calendar" ? "member" : def.key === "accounts" || def.key === "inventory" ? "staff" : "sales")) : "";
        return (
          <div key={a.id} className={`rounded-lg border p-3 flex flex-wrap items-center gap-3 ${on ? "" : "opacity-70"}`}>
            <label className="flex items-center gap-2 text-sm font-medium mr-auto min-w-[160px]">
              <input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => onToggle(a.module, e.target.checked)} /> {a.name}
            </label>
            {def && (
              <div className="flex items-center gap-2">
                <SelectField aria-label={`Role in ${a.name}`} disabled={!on} className="px-2.5 py-1.5 rounded-lg border bg-background text-sm" value={cur} onChange={(e) => onRole(def.key, e.target.value)}>
                  {def.options.filter((o) => ((!o.pack || modules.includes(o.pack)) && (!o.feature || features?.[o.feature])) || o.value === cur).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </SelectField>
                <span className="text-xs text-muted-foreground w-52">{def.options.find((o) => o.value === cur)?.hint}</span>
              </div>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
