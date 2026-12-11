"use client";

import { MessageCircle } from "lucide-react";
import { AiBox, CopyButton, aiPost } from "@/components/ui/ai-box";

type R = { summary: string; nextStep: string; message: string };

/** Lead page: AI summary of where the lead stands, the next step, and a follow-up message ready to send. */
export function LeadAi({ leadId, phone, className }: { leadId: string; phone?: string; className?: string }) {
  return (
    <AiBox<R> className={className} label="AI summary & next step" hint="Reads the lead, notes, tasks and WhatsApp chat" run={() => aiPost<R>(`/api/ai/lead/${leadId}`)}>
      {(r) => (
        <div className="space-y-2.5 text-sm">
          <p>{r.summary}</p>
          {r.nextStep && <p><span className="font-medium">Next step: </span>{r.nextStep}</p>}
          {r.message && (
            <div className="rounded-lg border bg-card p-2.5">
              <p className="text-xs font-medium text-muted-foreground mb-1">Follow-up message</p>
              <p className="whitespace-pre-wrap">{r.message}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <CopyButton text={r.message} />
                {phone && <a href={`https://wa.me/${phone}?text=${encodeURIComponent(r.message)}`} target="_blank" rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-accent"><MessageCircle className="w-3.5 h-3.5 text-green-600" />Open in WhatsApp</a>}
              </div>
            </div>
          )}
        </div>
      )}
    </AiBox>
  );
}
