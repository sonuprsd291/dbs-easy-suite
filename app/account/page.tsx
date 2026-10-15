"use client";

import { useState, type FormEvent } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { useCurrentUser } from "@/components/auth/use-current-user";

const input = "w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

export default function AccountPage() {
  const { user } = useCurrentUser();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) return setMsg({ type: "err", text: "New passwords don't match" });
    setBusy(true);
    const res = await fetch("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ type: "err", text: data.error || "Could not change password" });
    setCurrent(""); setNext(""); setConfirm("");
    setMsg({ type: "ok", text: "Password changed. Other devices have been signed out." });
  }

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <div className="page flex-1 overflow-y-auto">
        <div className="p-6 md:p-8 max-w-md mx-auto w-full">
          <h1 className="text-2xl font-bold mb-1">Your account</h1>
          <p className="text-muted-foreground text-sm mb-8">
            {user ? `${user.name} · ${user.email} · ${user.role === "admin" ? "Admin" : "User"}` : "…"}
          </p>
          <form onSubmit={submit} className="rounded-xl border bg-card p-6 space-y-4">
            <h2 className="text-base font-semibold">Change password</h2>
            <input className={input} type="password" placeholder="Current password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
            <input className={input} type="password" placeholder="New password (min 8)" autoComplete="new-password" minLength={8} required value={next} onChange={(e) => setNext(e.target.value)} />
            <input className={input} type="password" placeholder="Confirm new password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            {msg && <p className={`text-sm ${msg.type === "ok" ? "text-green-600" : "text-red-600"}`}>{msg.text}</p>}
            <button disabled={busy} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60">
              {busy ? "Saving…" : "Update password"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
