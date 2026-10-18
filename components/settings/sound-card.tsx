"use client";

import { useState } from "react";
import { Play, Trash2, Upload } from "lucide-react";
import { refreshPublicConfig, usePublicConfig } from "@/components/auth/use-public-config";
import { playAlert, setCustomSound } from "@/lib/sound";

/** Upload your own alert sound; it plays for new leads, messages, assignments and due tasks while the CRM is open. */
export function SoundCard() {
  const { soundUrl } = usePublicConfig();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true); setErr("");
    const type = file.type || (file.name.endsWith(".mp3") ? "audio/mpeg" : file.name.endsWith(".wav") ? "audio/wav" : file.name.endsWith(".m4a") ? "audio/mp4" : file.name.endsWith(".ogg") ? "audio/ogg" : "");
    const r = await fetch("/api/brand/sound", { method: "POST", headers: { "Content-Type": type }, body: file }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (r?.ok) { setCustomSound(d.url); refreshPublicConfig(); setTimeout(() => playAlert("lead"), 100); } else setErr(d.error || "Upload failed");
  }
  async function remove() {
    setBusy(true); setErr("");
    const r = await fetch("/api/brand/sound", { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (r?.ok) { setCustomSound(""); refreshPublicConfig(); } else setErr("Could not remove the sound");
  }

  return (
    <div className="rounded-xl border bg-card p-6 space-y-4">
      <div>
        <h2 className="text-base font-semibold">Alert sound</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Plays for new leads, WhatsApp messages, assigned leads and due tasks while the CRM is open, on every device. Without your own file, built-in chimes are used.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm cursor-pointer hover:bg-muted ${busy ? "opacity-60 pointer-events-none" : ""}`}>
          <Upload className="w-4 h-4" /> {busy ? "Uploading…" : soundUrl ? "Replace sound" : "Upload sound"}
          <input type="file" accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/aac,.mp3,.wav,.ogg,.m4a" className="sr-only" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <button type="button" onClick={() => playAlert("lead")} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm hover:bg-muted"><Play className="w-4 h-4" /> Test</button>
        {soundUrl && <button type="button" onClick={remove} disabled={busy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm text-red-600 hover:bg-muted"><Trash2 className="w-4 h-4" /> Use built-in</button>}
      </div>
      <p className="text-xs text-muted-foreground">MP3, WAV, OGG or M4A, under 600 KB (a clip of a few seconds works best). Each person can mute it with the speaker icon in the notifications panel.</p>
      {err && <p role="alert" className="text-xs text-red-500">{err}</p>}
    </div>
  );
}
