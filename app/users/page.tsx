"use client";

import { RowsSkeleton } from "@/components/ui/skeletons";
import { Dropdown } from "@/components/ui/dropdown";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { useCurrentUser } from "@/components/auth/use-current-user";

type Row = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
  active: boolean;
  lastLoginAt: string | null;
  totpEnabled?: boolean;
};

const input = "w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

function fmt(d: string | null) {
  if (!d) return "Never";
  return new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const ROLE_OPTIONS = [
  { value: "user", label: "User" },
  { value: "admin", label: "Admin" },
];

export default function UsersPage() {
  const { user: me } = useCurrentUser();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "user" as "admin" | "user" });
  const [busy, setBusy] = useState(false);

  const flash = (type: "ok" | "err", text: string) => {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 4000);
  };

  const load = useCallback(async () => {
    const res = await fetch("/api/users");
    if (res.ok) setRows(await res.json());
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function call(url: string, method: string, body?: unknown, okText?: string) {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      flash("err", data.error || "Something went wrong");
      return false;
    }
    if (okText) flash("ok", okText);
    await load();
    return true;
  }

  async function addUser(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await call("/api/users", "POST", form, `${form.name} added. Share their email and password with them.`);
    if (ok) setForm({ name: "", email: "", password: "", role: "user" });
    setBusy(false);
  }

  function resetPassword(r: Row) {
    const pw = window.prompt(`New password for ${r.name} (min 8 characters):`);
    if (pw) call(`/api/users/${r.id}`, "PATCH", { password: pw }, `Password reset for ${r.name}. They've been signed out.`);
  }

  // Deactivating or deleting someone: choose where their leads go first
  const [leaving, setLeaving] = useState<{ row: Row; action: "deactivate" | "delete" } | null>(null);
  const [moveTo, setMoveTo] = useState("");
  async function confirmLeave() {
    if (!leaving) return;
    const { row, action } = leaving;
    const ok = action === "delete"
      ? await call(`/api/users/${row.id}?reassignTo=${encodeURIComponent(moveTo)}`, "DELETE", undefined, `${row.name} deleted${moveTo ? "; their leads were reassigned" : "; their leads are now unassigned"}`)
      : await call(`/api/users/${row.id}`, "PATCH", { active: false, reassignTo: moveTo }, `${row.name} deactivated${moveTo ? "; their leads were reassigned" : "; their leads are now unassigned"}`);
    if (ok) setLeaving(null);
  }
  function reset2fa(r: Row) {
    if (window.confirm(`Turn off two-step sign-in for ${r.name}? Use this if they lost their phone.`)) call(`/api/users/${r.id}`, "PATCH", { resetTotp: true }, `Two-step sign-in reset for ${r.name}`);
  }

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <div className="page flex-1 overflow-y-auto">
        <div className="p-6 md:p-8 max-w-4xl mx-auto w-full space-y-8">
          <div>
            <h1 className="text-2xl font-bold mb-1">Team</h1>
            <p className="text-muted-foreground text-sm">
              <b>Admins</b> manage settings, the team, and can delete leads. <b>Users</b> work the pipeline and WhatsApp inbox.
            </p>
          </div>

          {msg && (
            <div className={`rounded-lg px-4 py-2.5 text-sm ${msg.type === "ok" ? "bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300" : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"}`}>
              {msg.text}
            </div>
          )}

          <form onSubmit={addUser} className="rounded-xl border bg-card p-6 space-y-4">
            <h2 className="text-base font-semibold">Add a team member</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <input className={input} placeholder="Full name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input className={input} placeholder="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <input className={input} placeholder="Temporary password (min 8)" type="text" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <Dropdown aria-label="Role" value={form.role} onChange={(v) => setForm({ ...form, role: v as "admin" | "user" })} options={ROLE_OPTIONS} />
            </div>
            <button disabled={busy} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60">
              {busy ? "Adding…" : "Add member"}
            </button>
          </form>

          {leaving && (
            <div role="dialog" aria-label="Move leads" className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-5 space-y-3">
              <p className="text-sm font-medium">{leaving.action === "delete" ? `Delete ${leaving.row.name}?` : `Deactivate ${leaving.row.name}?`} Who should get their leads?</p>
              <div className="max-w-xs">
                <Dropdown aria-label="Move leads to" value={moveTo} onChange={setMoveTo}
                  options={[{ value: "", label: "Nobody (leave unassigned)" }, ...rows.filter((x) => x.active && x.id !== leaving.row.id).map((x) => ({ value: x.id, label: x.name }))]} />
              </div>
              <div className="flex gap-2">
                <button onClick={confirmLeave} className={`px-4 py-2 rounded-lg text-white text-sm font-medium ${leaving.action === "delete" ? "bg-red-600 hover:bg-red-700" : "bg-indigo-600 hover:bg-indigo-700"}`}>{leaving.action === "delete" ? "Delete user" : "Deactivate"}</button>
                <button onClick={() => setLeaving(null)} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
              </div>
            </div>
          )}

          <div className="rounded-xl border bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground border-b">
                <tr>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Last sign-in</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr><td colSpan={5} className="px-4 py-4"><RowsSkeleton rows={3} /></td></tr>
                )}
                {rows.map((r) => {
                  const isMe = r.id === me?.id;
                  return (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="px-4 py-3">
                        <div className="font-medium">{r.name}{isMe && <span className="text-muted-foreground font-normal"> (you)</span>}</div>
                        <div className="text-xs text-muted-foreground">{r.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="w-28">
                          <Dropdown
                            size="sm"
                            aria-label={`Role for ${r.name}`}
                            value={r.role}
                            options={ROLE_OPTIONS}
                            onChange={(v) => call(`/api/users/${r.id}`, "PATCH", { role: v }, `${r.name} is now ${v === "admin" ? "an admin" : "a user"}`)}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          disabled={isMe}
                          onClick={() => (r.active ? (setMoveTo(""), setLeaving({ row: r, action: "deactivate" })) : call(`/api/users/${r.id}`, "PATCH", { active: true }, `${r.name} reactivated`))}
                          className={`px-2 py-0.5 rounded-full text-xs font-medium disabled:cursor-not-allowed ${r.active ? "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300" : "bg-muted text-muted-foreground"}`}
                          title={isMe ? "You can't deactivate yourself" : r.active ? "Click to deactivate" : "Click to reactivate"}
                        >
                          {r.active ? "Active" : "Inactive"}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap tabular-nums">{fmt(r.lastLoginAt)}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                        <button onClick={() => resetPassword(r)} className="text-indigo-600 hover:underline">Reset password</button>
                        {r.totpEnabled && !isMe && <button onClick={() => reset2fa(r)} className="text-indigo-600 hover:underline">Reset 2-step</button>}
                        {!isMe && <button onClick={() => (setMoveTo(""), setLeaving({ row: r, action: "delete" }))} className="text-red-600 hover:underline">Delete</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
