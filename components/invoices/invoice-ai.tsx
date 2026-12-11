"use client";

import { MessageCircle } from "lucide-react";
import { AiBox, CopyButton, aiPost } from "@/components/ui/ai-box";

/** Invoice with money due (or a quote awaiting an answer): AI writes a reminder to copy or open in WhatsApp. */
export function InvoiceAi({ id, quote, overdue, phone }: { id: string; quote: boolean; overdue: boolean; phone?: string | null }) {
  const digits = (phone || "").replace(/\D/g, "");
  const wa = digits.length === 10 ? `91${digits}` : digits;
  return (
    <AiBox<{ message: string }> label={quote ? "Write a follow-up" : overdue ? "Write a payment reminder (overdue)" : "Write a payment reminder"}
      run={() => aiPost(`/api/ai/invoice/${id}`, { tone: overdue ? "firm" : "gentle" })}>
      {(r) => (
        <div className="space-y-2">
          <p className="whitespace-pre-wrap text-sm rounded-lg border bg-card p-2.5">{r.message}</p>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={r.message} />
            {wa && <a href={`https://wa.me/${wa}?text=${encodeURIComponent(r.message)}`} target="_blank" rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-accent"><MessageCircle className="w-3.5 h-3.5 text-green-600" />Open in WhatsApp</a>}
          </div>
        </div>
      )}
    </AiBox>
  );
}
