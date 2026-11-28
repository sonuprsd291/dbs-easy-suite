"use client";

import { useRef, useState } from "react";
import { Camera, X } from "lucide-react";

export type PhotoRef = "grn" | "disp";
export type Photo = { id: string; kind: string };
export const PHOTO_KINDS: Record<PhotoRef, [string, string][]> = {
  grn: [["invoice", "Supplier invoice"], ["damaged", "Damaged goods"]],
  disp: [["challan", "Signed challan"], ["damaged", "Damaged goods"]],
};
const label = (ref: PhotoRef, k: string) => PHOTO_KINDS[ref].find(([x]) => x === k)?.[1] ?? "Photo";

/** Phone photos are big: shrink to 1600 px JPEG before upload (falls back to the original) */
async function shrink(f: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(f);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && f.size < 1.5e6) return f;
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok) => c.toBlob((b) => ok(b ?? f), "image/jpeg", 0.82));
  } catch { return f; }
}

export async function uploadPhoto(ref: PhotoRef, id: string, kind: string, f: File): Promise<string | null> {
  const fd = new FormData();
  const b = await shrink(f);
  fd.append("file", b, b === f ? f.name : "photo.jpg");
  const r = await fetch(`/api/bottling/files?ref=${ref}&id=${encodeURIComponent(id)}&kind=${kind}`, { method: "POST", body: fd });
  if (r.ok) return null;
  return ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't upload the photo";
}

/** Before saving: pick photos (opens the camera on phones); they upload once the record exists */
export function PhotoPicker({ refType: kindsOf, value, onChange }: { refType: PhotoRef; value: { kind: string; file: File }[]; onChange: (v: { kind: string; file: File }[]) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {PHOTO_KINDS[kindsOf].map(([k, l]) => <PickButton key={k} text={l} onPick={(fs) => onChange([...value, ...fs.map((file) => ({ kind: k, file }))])} />)}
      </div>
      {value.length > 0 && <ul className="flex flex-wrap gap-2">{value.map((p, i) => (
        <li key={i} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={URL.createObjectURL(p.file)} alt={label(kindsOf, p.kind)} className="h-16 w-16 rounded-lg object-cover border" />
          <span className="absolute bottom-0 inset-x-0 text-[9px] bg-black/60 text-white text-center rounded-b-lg truncate px-0.5">{label(kindsOf, p.kind)}</span>
          <button type="button" aria-label="Remove photo" className="absolute -top-1.5 -right-1.5 rounded-full bg-card border p-0.5" onClick={() => onChange(value.filter((_, j) => j !== i))}><X className="w-3 h-3" /></button>
        </li>))}</ul>}
    </div>
  );
}

function PickButton({ text, onPick, disabled }: { text: string; onPick: (f: File[]) => void; disabled?: boolean }) {
  const inp = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" disabled={disabled} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-sm hover:bg-muted disabled:opacity-50" onClick={() => inp.current?.click()}><Camera className="w-4 h-4" /> {text}</button>
      <input ref={inp} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; if (fs.length) onPick(fs); }} />
    </>
  );
}

/** On a saved record: thumbnails (tap to open) and "add photo" */
export function PhotoStrip({ refType, id, photos, canAdd, onChanged, onError }: { refType: PhotoRef; id: string; photos: Photo[]; canAdd: boolean; onChanged: () => void; onError: (t: string) => void }) {
  const [busy, setBusy] = useState(false);
  if (!photos.length && !canAdd) return null;
  async function add(kind: string, fs: File[]) {
    setBusy(true);
    for (const f of fs) { const e = await uploadPhoto(refType, id, kind, f); if (e) { onError(e); break; } }
    setBusy(false); onChanged();
  }
  return (
    <div className="flex flex-wrap items-center gap-2 mt-2">
      {photos.map((p) => (
        <a key={p.id} href={`/api/bottling/files/${p.id}`} target="_blank" rel="noreferrer" className="relative block" title={label(refType, p.kind)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/bottling/files/${p.id}`} alt={label(refType, p.kind)} loading="lazy" className="h-12 w-12 rounded-lg object-cover border" />
        </a>
      ))}
      {canAdd && PHOTO_KINDS[refType].map(([k, l]) => <PickButton key={k} disabled={busy} text={busy ? "Uploading…" : l} onPick={(fs) => add(k, fs)} />)}
    </div>
  );
}
