"use client";

import { w } from "@/lib/words";
import { useRef, useState } from "react";
import { Check, FolderOpen, Loader2, Paperclip, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TemplatePicker } from "./template-picker";

const MAX_FILES = 5;
const MAX_TOTAL = 15 * 1024 * 1024;
type LeadFile = { id: string; filename: string; size: number };
type Picked = { key: string; name: string; size: number; file?: File; attachmentId?: string };
const fmt = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function LeadEmail({ leadId, email, name, onSent }: { leadId: string; email: string; name: string; onSent: () => void }) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState(`Hi ${name.split(" ")[0]},\n\n`);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [files, setFiles] = useState<Picked[]>([]);
  const [leadFiles, setLeadFiles] = useState<LeadFile[] | null>(null);
  const [showLeadFiles, setShowLeadFiles] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const total = files.reduce((n, f) => n + f.size, 0);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next = [...files, ...Array.from(list).map((f) => ({ key: `${f.name}-${f.size}-${f.lastModified}`, name: f.name, size: f.size, file: f }))];
    const uniq = next.filter((f, i) => next.findIndex((x) => x.key === f.key) === i);
    setError(uniq.length > MAX_FILES ? `Attach up to ${MAX_FILES} files` : uniq.reduce((n, f) => n + f.size, 0) > MAX_TOTAL ? `Keep the attachments under ${MAX_TOTAL / 1048576} MB in total` : "");
    setFiles(uniq.slice(0, MAX_FILES));
  }
  async function openLeadFiles() {
    setShowLeadFiles((o) => !o);
    if (leadFiles === null) {
      const r = await fetch(`/api/leads/${leadId}/attachments`).catch(() => null);
      setLeadFiles(r?.ok ? await r.json() : []);
    }
  }
  function addLeadFile(f: LeadFile) {
    if (files.some((x) => x.attachmentId === f.id)) return;
    if (files.length >= MAX_FILES) { setError(`Attach up to ${MAX_FILES} files`); return; }
    setFiles([...files, { key: f.id, name: f.filename, size: f.size, attachmentId: f.id }]);
  }

  async function send() {
    setSending(true); setError(""); setSent(false);
    try {
      const init: RequestInit = files.length
        ? (() => { const fd = new FormData(); fd.set("subject", subject); fd.set("body", body); fd.set("to", email); for (const f of files) { if (f.file) fd.append("file", f.file); else if (f.attachmentId) fd.append("attachmentId", f.attachmentId); } return { method: "POST", body: fd }; })()
        : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject, body, to: email }) };
      const r = await fetch(`/api/leads/${leadId}/email`, init);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Could not send the email");
      setSent(true); setSubject(""); setBody(`Hi ${name.split(" ")[0]},\n\n`); setFiles([]);
      onSent();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not send the email"); }
    finally { setSending(false); }
  }

  return (
    <div className="space-y-3 max-w-2xl">
      <p className="text-sm text-muted-foreground">To <span className="text-foreground font-medium break-all">{email}</span>. Replies go to your login email. Sent emails appear in Activity.</p>
      <TemplatePicker channel="email" lead={{ name }} onPick={(t) => { if (t.subject) setSubject(t.subject); setBody(t.body); }} />
      <div className="space-y-1.5">
        <Label htmlFor="mail-subject">Subject</Label>
        <Input id="mail-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="mail-body">Message</Label>
        <textarea id="mail-body" value={body} onChange={(e) => setBody(e.target.value)} rows={10}
          className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 resize-y" />
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => input.current?.click()} disabled={files.length >= MAX_FILES} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm hover:bg-muted disabled:opacity-50"><Paperclip className="w-4 h-4" /> Attach files</button>
          <button type="button" onClick={openLeadFiles} aria-expanded={showLeadFiles} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm hover:bg-muted"><FolderOpen className="w-4 h-4" /> {w("From this lead's files")}</button>
          <input ref={input} type="file" multiple className="sr-only" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
          <span className="text-xs text-muted-foreground">Up to {MAX_FILES} files, {MAX_TOTAL / 1048576} MB in total</span>
        </div>
        {showLeadFiles && (
          <div className="rounded-lg border bg-card p-2 space-y-1 max-h-48 overflow-y-auto">
            {leadFiles === null ? <p className="text-xs text-muted-foreground px-2 py-1">Loading…</p>
              : leadFiles.length === 0 ? <p className="text-xs text-muted-foreground px-2 py-1">{w("No files on this lead yet. Upload them in the Files tab.")}</p>
              : leadFiles.map((f) => (
                <button key={f.id} type="button" onClick={() => addLeadFile(f)} disabled={files.some((x) => x.attachmentId === f.id)} className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left text-sm hover:bg-muted disabled:opacity-50">
                  <span className="truncate">{f.filename}</span><span className="text-xs text-muted-foreground shrink-0">{fmt(f.size)}</span>
                </button>
              ))}
          </div>
        )}
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Attached files">
            {files.map((f) => (
              <li key={f.key} className="inline-flex items-center gap-1.5 rounded-full border bg-muted/50 pl-3 pr-1.5 py-1 text-xs max-w-full">
                <Paperclip className="w-3 h-3 shrink-0" /><span className="truncate max-w-[14rem]">{f.name}</span><span className="text-muted-foreground shrink-0">{fmt(f.size)}</span>
                <button type="button" onClick={() => { setFiles(files.filter((x) => x.key !== f.key)); setError(""); }} aria-label={`Remove ${f.name}`} className="p-1 rounded-full hover:bg-background"><X className="w-3 h-3" /></button>
              </li>
            ))}
          </ul>
        )}
        {total > MAX_TOTAL && <p className="text-xs text-red-600">Attachments are {fmt(total)}; keep them under {MAX_TOTAL / 1048576} MB.</p>}
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {sent && <p role="status" className="text-sm text-green-600 inline-flex items-center gap-1"><Check className="w-4 h-4" /> Email sent</p>}
      <Button onClick={send} disabled={sending || !subject.trim() || !body.trim() || total > MAX_TOTAL} className="bg-indigo-600 hover:bg-indigo-700 gap-1.5">
        {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Send className="w-3.5 h-3.5" /> Send email</>}
      </Button>
    </div>
  );
}
