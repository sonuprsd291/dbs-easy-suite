"use client";

import { useState } from "react";
import { Check, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TemplatePicker } from "./template-picker";

export function LeadEmail({ leadId, email, name, onSent }: { leadId: string; email: string; name: string; onSent: () => void }) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState(`Hi ${name.split(" ")[0]},\n\n`);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function send() {
    setSending(true); setError(""); setSent(false);
    try {
      const r = await fetch(`/api/leads/${leadId}/email`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject, body, to: email }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Could not send the email");
      setSent(true); setSubject(""); setBody(`Hi ${name.split(" ")[0]},\n\n`);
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
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {sent && <p role="status" className="text-sm text-green-600 inline-flex items-center gap-1"><Check className="w-4 h-4" /> Email sent</p>}
      <Button onClick={send} disabled={sending || !subject.trim() || !body.trim()} className="bg-indigo-600 hover:bg-indigo-700 gap-1.5">
        {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Send className="w-3.5 h-3.5" /> Send email</>}
      </Button>
    </div>
  );
}
