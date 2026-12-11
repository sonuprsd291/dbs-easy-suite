/** Every PDF the suite makes for a lead (quotes, invoices, device receipts), listed on the lead's Files tab. */
import type { PublicUser } from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { moduleOn } from "@/lib/modules";
import { userHasApp } from "@/lib/apps";
import { canSeeInvoice, invoiceModuleOn } from "@/lib/invoice-api";
import { listInvoices } from "@/lib/invoice-db";
import { formatINR } from "@/lib/gst";
import { docLabel, isEstimate } from "@/lib/invoice-types";
import { repairDb } from "@/lib/packs/repair/db";
import { canSeeJob } from "@/lib/packs/repair/access";
import { deviceName } from "@/lib/packs/repair/shared";

export type LeadDocument = { id: string; kind: "quote" | "invoice" | "receipt"; title: string; detail: string; url: string; createdAt: string };

export function leadDocuments(user: PublicUser, leadId: string): LeadDocument[] {
  const out: LeadDocument[] = [];
  if (invoiceModuleOn() && userHasApp(user, "invoice")) {
    for (const inv of listInvoices({ leadId, archived: "exclude" })) {
      if (!canSeeInvoice(user, inv)) continue;
      out.push({
        id: `inv:${inv.id}`, kind: isEstimate(inv.type) ? "quote" : "invoice", title: `${docLabel(inv.type)} ${inv.number}`,
        detail: `${formatINR(inv.total)} · ${inv.displayStatus}`,
        url: `/api/invoices/${inv.id}/pdf`, createdAt: inv.createdAt,
      });
    }
  }
  if (moduleOn(enabledModules(), "repair")) {
    for (const job of repairDb.list({ leadId })) {
      if (!canSeeJob(user, job)) continue;
      out.push({ id: `job:${job.id}`, kind: "receipt", title: `Device receipt ${job.code}`, detail: deviceName(job), url: `/api/repair/jobs/${job.id}/docs?pdf=receipt`, createdAt: job.createdAt });
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
