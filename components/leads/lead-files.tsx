"use client";

import { RowsSkeleton } from "@/components/ui/skeletons";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Image as ImageIcon, Loader2, Paperclip, Receipt, Trash2, Upload } from "lucide-react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { formatBytes, timeAgo } from "./time";

type Att = { id: string; userId: string | null; userName: string | null; filename: string; mime: string; size: number; createdAt: string };
type Doc = { id: string; kind: "quote" | "invoice" | "receipt"; title: string; detail: string; url: string; createdAt: string };
const MAX_MB = 15;

export function LeadFiles({ leadId, onChanged }: { leadId: string; onChanged?: () => void }) {
  const { user } = useCurrentUser();
  const [files, setFiles] = useState<Att[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [r, d] = await Promise.all([
        fetch(`/api/leads/${leadId}/attachments`, { cache: "no-store" }),
        fetch(`/api/leads/${leadId}/documents`, { cache: "no-store" }).catch(() => null),
      ]);
      if (r.ok) setFiles(await r.json());
      if (d?.ok) setDocs(await d.json());
    } finally { setLoading(false); onChanged?.(); }
  }, [leadId, onChanged]);
  useEffect(() => { load(); }, [load]);

  async function upload(list: FileList | File[]) {
    const arr = Array.from(list);
    if (arr.length === 0) return;
    const big = arr.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (big) { setError(`${big.name} is larger than ${MAX_MB} MB`); return; }
    setUploading(true); setError("");
    try {
      const fd = new FormData();
      arr.forEach((f) => fd.append("file", f));
      const r = await fetch(`/api/leads/${leadId}/attachments`, { method: "POST", body: fd });
      if (!r.ok) { setError((await r.json().catch(() => ({}))).error || "Upload failed"); return; }
      await load();
    } catch { setError("Upload failed — check your connection"); }
    finally { setUploading(false); if (inputRef.current) inputRef.current.value = ""; }
  }

  async function remove(a: Att) {
    if (!confirm(`Delete ${a.filename}?`)) return;
    setFiles((f) => f.filter((x) => x.id !== a.id));
    await fetch(`/api/attachments/${a.id}`, { method: "DELETE" }).catch(() => {});
    load();
  }

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}
        className={`rounded-lg border-2 border-dashed p-5 text-center transition-colors ${drag ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/30" : "border-border"}`}
      >
        <input ref={inputRef} type="file" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
        {uploading ? (
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Uploading…</div>
        ) : (
          <>
            <Upload className="w-5 h-5 mx-auto text-muted-foreground mb-1.5" />
            <p className="text-sm">
              Drop files here or{" "}
              <button type="button" className="text-indigo-600 hover:underline" onClick={() => inputRef.current?.click()}>browse</button>
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">Quotes, IDs, photos, contracts — up to {MAX_MB} MB each</p>
          </>
        )}
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}

      {!loading && docs.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Documents</p>
          <ul className="space-y-2">
            {docs.map((d) => {
              const Icon = d.kind === "invoice" ? Receipt : FileText;
              return (
                <li key={d.id} className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5">
                  <div className="w-10 h-10 rounded bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center shrink-0"><Icon className="w-4 h-4 text-indigo-600 dark:text-indigo-400" /></div>
                  <div className="min-w-0 flex-1">
                    <a href={d.url} target="_blank" rel="noreferrer" className="text-sm font-medium hover:underline truncate block">{d.title}.pdf</a>
                    <p className="text-xs text-muted-foreground truncate">{d.detail} · {timeAgo(d.createdAt)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          {files.length > 0 && <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-2">Uploaded</p>}
        </div>
      )}

      {loading ? (
        <RowsSkeleton rows={3} />
      ) : files.length === 0 ? (
        docs.length > 0 ? null :
        <p className="text-sm text-muted-foreground text-center py-2">No files yet.</p>
      ) : (
        <ul className="space-y-2">
          {files.map((a) => {
            const isImg = a.mime.startsWith("image/") && a.mime !== "image/svg+xml";
            const Icon = isImg ? ImageIcon : a.mime === "application/pdf" ? FileText : Paperclip;
            return (
              <li key={a.id} className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5 group">
                {isImg ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/attachments/${a.id}`} alt="" className="w-10 h-10 rounded object-cover shrink-0 bg-muted" />
                ) : (
                  <div className="w-10 h-10 rounded bg-muted flex items-center justify-center shrink-0"><Icon className="w-4 h-4 text-muted-foreground" /></div>
                )}
                <div className="min-w-0 flex-1">
                  <a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer" className="text-sm font-medium hover:underline truncate block">{a.filename}</a>
                  <p className="text-xs text-muted-foreground">{formatBytes(a.size)} · {a.userName ?? "Former user"} · {timeAgo(a.createdAt)}</p>
                </div>
                {(a.userId === user?.id || user?.role === "admin") && (
                  <button onClick={() => remove(a)} aria-label={`Delete ${a.filename}`}
                    className="p-1 rounded text-muted-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-red-500">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
