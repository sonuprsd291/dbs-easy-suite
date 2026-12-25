/**
 * Facebook Page and Instagram webhook payloads: Instant Form leads (leadgen) plus DMs and comments (Social inbox).
 * Used by the direct webhook (app/api/meta/leads/webhook) and by events relayed from the DBS connect service.
 */
import { importLeadgen } from "@/lib/meta-leads";
import { logLead, type LeadVia } from "@/lib/meta-lead-log";
import { handleSocialWebhook } from "@/lib/social";

type Body = { object?: string; entry?: { id?: string; messaging?: unknown[]; changes?: { field?: string; value?: { leadgen_id?: string } & Record<string, unknown> }[] }[] };

/** Returns false when a lead import failed (Meta should retry) */
export async function processPagePayload(body: Body, via: LeadVia = "app"): Promise<boolean> {
  // DMs and comments (Instagram & Facebook inbox); errors are logged, never retried
  await handleSocialWebhook(body as never).catch((e) => console.warn("[social] webhook", e instanceof Error ? e.message : e));
  let ok = true;
  for (const entry of body.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      const id = ch.field === "leadgen" ? ch.value?.leadgen_id : undefined;
      if (!id) continue;
      try { logLead(via, String(id), await importLeadgen(String(id))); }
      catch (e) {
        ok = false;
        const msg = e instanceof Error ? e.message : String(e);
        logLead(via, String(id), "failed", msg);
        console.error("[meta leads] import failed:", msg);
      }
    }
  }
  return ok;
}
