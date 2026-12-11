import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { repairRole } from "@/lib/packs/repair/access";
import { visibleJob } from "@/lib/packs/repair/service";
import { docStates, queueDoc, renderReceiptPdf, type DocKind } from "@/lib/packs/repair/docs";

type Ctx = { params: Promise<{ id: string }> };

/** Where the receipt / invoice / paid-invoice PDFs are (queued, sent, failed). */
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const job = visibleJob(auth.user, (await params).id);
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  // ?pdf=receipt: the device receipt to download or print
  if (req.nextUrl.searchParams.get("pdf") === "receipt") {
    const pdf = await renderReceiptPdf(job);
    return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${req.nextUrl.searchParams.get("download") ? "attachment" : "inline"}; filename="Receipt-${job.code.replace(/[^\w-]+/g, "-")}.pdf"`, "Cache-Control": "private, no-store" } });
  }
  return NextResponse.json(docStates(job.id));
}

/** Send (or resend) one PDF on WhatsApp. { kind: "receipt" | "invoice" | "paid" } */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (repairRole(auth.user) === "technician") return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const job = visibleJob(auth.user, (await params).id);
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const kind = ((await req.json().catch(() => ({}))) as { kind?: string }).kind as DocKind;
  if (!["receipt", "invoice", "paid"].includes(kind)) return NextResponse.json({ error: "Unknown document" }, { status: 400 });
  const r = await queueDoc(job, kind, true);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json(docStates(job.id));
}
