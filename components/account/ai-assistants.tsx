"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, Check, Copy, KeyRound, Plug, Trash2 } from "lucide-react";
import { SelectField } from "@/components/ui/select-field";

type Tok = { id: string; name: string; kind: "pat" | "oauth"; scope: "read" | "write"; prefix: string | null; createdAt: string; lastUsedAt: string | null };

const when = (s: string | null) => (s ? new Date(s).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "Never");

function CopyField({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }
    catch { /* clipboard blocked: the text is selectable */ }
  };
  return (
    <div className="flex items-stretch rounded-lg border bg-muted/40 overflow-hidden">
      <code aria-label={label} className="flex-1 min-w-0 px-3 py-2 text-xs font-mono break-all select-all">{value}</code>
      <button type="button" onClick={copy} aria-label={`Copy ${label}`} className="px-3 border-l text-muted-foreground hover:text-foreground hover:bg-muted shrink-0">
        {done ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
      </button>
    </div>
  );
}

/** My account → AI assistants: connect Claude (or another MCP client) to this workspace as yourself */
export function AiAssistants() {
  const [on, setOn] = useState<boolean | null>(null);
  const [writes, setWrites] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [scope, setScopeNew] = useState<"read" | "write">("read");
  const [tokens, setTokens] = useState<Tok[]>([]);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ token: string; name: string } | null>(null);
  const [err, setErr] = useState("");
  const url = typeof window !== "undefined" ? `${window.location.origin}/api/mcp` : "/api/mcp";

  const load = useCallback(async () => {
    const r = await fetch("/api/account/tokens", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const d = await r.json(); setOn(d.on); setTokens(d.tokens ?? []); setWrites(d.writesAllowed !== false); setIsAdmin(!!d.isAdmin);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create() {
    setErr("");
    const r = await fetch("/api/account/tokens", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name || "Personal token", scope }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) { setErr(d.error || "Could not create the token"); return; }
    setFresh({ token: d.token, name: d.name }); setName(""); void load();
  }
  async function changeScope(t: Tok, s: "read" | "write") {
    setErr("");
    const r = await fetch(`/api/account/tokens/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: s }) }).catch(() => null);
    if (!r?.ok) { setErr("Could not change its access"); return; }
    void load();
  }
  async function setWorkspaceWrites(v: boolean) {
    setErr("");
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "ai.writes": v ? "1" : "0" }) }).catch(() => null);
    if (!r?.ok) { setErr("Could not save"); return; }
    setWrites(v);
  }
  const access = (t: Tok) => (
    <SelectField aria-label={`Access for ${t.name}`} value={writes ? t.scope : "read"} disabled={!writes} onChange={(e) => void changeScope(t, e.target.value as "read" | "write")}
      className="h-8 rounded-md border bg-background px-2 text-xs disabled:opacity-60">
      <option value="read">Read only</option><option value="write">Read and write</option>
    </SelectField>
  );
  async function remove(t: Tok) {
    setErr("");
    const r = await fetch(`/api/account/tokens/${t.id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) { setErr("Could not remove it"); return; }
    if (fresh && t.kind === "pat") setFresh(null);
    void load();
  }

  if (on === null) return null;
  const apps = tokens.filter((t) => t.kind === "oauth"), pats = tokens.filter((t) => t.kind === "pat");
  return (
    <section id="ai" className="scroll-mt-6 rounded-xl border bg-card p-6 space-y-5">
      <div>
        <h2 className="font-semibold flex items-center gap-2"><Bot className="w-4 h-4 text-indigo-600" /> AI assistants</h2>
        <p className="text-sm text-muted-foreground mt-1">Connect Claude or another AI assistant to work in this workspace as you: find leads, add notes and tasks, draft quotes. It only sees and changes what you can.</p>
      </div>
      {!on ? (
        <p className="text-sm rounded-lg bg-muted/60 px-3 py-2.5">Switched off for this workspace. An admin can turn on <span className="font-medium">AI assistants (MCP)</span> in Core settings → Features.</p>
      ) : (<>
        {isAdmin && (
          <label className="flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer hover:bg-muted/50">
            <input type="checkbox" checked={writes} onChange={(e) => void setWorkspaceWrites(e.target.checked)} className="mt-0.5 w-4 h-4 accent-indigo-600" />
            <span className="text-sm"><span className="block font-medium">Allow changes through AI assistants (whole workspace)</span>
              <span className="block text-xs text-muted-foreground">When off, every connection is read-only, whatever each person chose. Admins only.</span></span>
          </label>
        )}
        {!writes && !isAdmin && <p className="text-xs rounded-lg bg-muted/60 px-3 py-2">Your admin has made AI assistants read-only for this workspace.</p>}
        <div className="space-y-2">
          <p className="text-sm font-medium">Server address</p>
          <CopyField value={url} label="MCP server address" />
          <ol className="text-sm text-muted-foreground list-decimal pl-5 space-y-1">
            <li>In Claude, open Settings → Connectors → Add custom connector.</li>
            <li>Paste the address above and choose Connect.</li>
            <li>Sign in here if asked, then choose Allow.</li>
          </ol>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium flex items-center gap-1.5"><Plug className="w-3.5 h-3.5" /> Connected apps</p>
          {apps.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : (
            <ul className="divide-y rounded-lg border">{apps.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="flex-1 min-w-0"><span className="font-medium">{t.name}</span><span className="block text-xs text-muted-foreground">Connected {when(t.createdAt)} · last used {when(t.lastUsedAt)}</span></span>
                {access(t)}
                <button type="button" onClick={() => remove(t)} className="text-xs text-red-600 hover:underline">Disconnect</button>
              </li>
            ))}</ul>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium flex items-center gap-1.5"><KeyRound className="w-3.5 h-3.5" /> Personal tokens</p>
          <p className="text-xs text-muted-foreground">For Claude Code, Claude Desktop config files, n8n or scripts. A token works as you until you delete it; keep it secret.</p>
          {fresh && (
            <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-3 space-y-2">
              <p className="text-sm font-medium">Copy &ldquo;{fresh.name}&rdquo; now. It won&apos;t be shown again.</p>
              <CopyField value={fresh.token} label="token" />
              <p className="text-xs text-muted-foreground">Claude Code:</p>
              <CopyField value={`claude mcp add --transport http dbs ${url} --header "Authorization: Bearer ${fresh.token}"`} label="Claude Code command" />
            </div>
          )}
          <form onSubmit={(e) => { e.preventDefault(); void create(); }} className="flex flex-wrap gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Name, e.g. Claude Code on laptop" aria-label="Token name"
              className="flex-1 basis-full sm:basis-48 min-w-0 px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            <SelectField aria-label="New token access" value={writes ? scope : "read"} disabled={!writes} onChange={(e) => setScopeNew(e.target.value as "read" | "write")} className="rounded-lg border bg-background px-2 text-sm disabled:opacity-60">
              <option value="read">Read only</option><option value="write">Read and write</option>
            </SelectField>
            <button type="submit" className="px-3 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 shrink-0">Create token</button>
          </form>
          {pats.length > 0 && (
            <ul className="divide-y rounded-lg border">{pats.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="flex-1 min-w-0"><span className="font-medium">{t.name}</span> <code className="text-xs text-muted-foreground">{t.prefix}…</code>
                  <span className="block text-xs text-muted-foreground">Created {when(t.createdAt)} · last used {when(t.lastUsedAt)}</span></span>
                {access(t)}
                <button type="button" onClick={() => remove(t)} aria-label={`Delete token ${t.name}`} className="p-1.5 rounded text-muted-foreground hover:text-red-600 hover:bg-muted"><Trash2 className="w-4 h-4" /></button>
              </li>
            ))}</ul>
          )}
        </div>
      </>)}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
    </section>
  );
}
