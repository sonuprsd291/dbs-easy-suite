import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice, invoiceRole, logOnLead } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { archiveBlock, deleteBlock, getInvoice, removeInvoice, setArchived } from "@/lib/invoice-db";

/**
 * { ids: string[], action: "archive" | "unarchive" | "delete" } — the same rules as one at a time.
 * Returns which were done and, for the rest, why not.
 */
export async function POST(req: NextRequest) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  if (invoiceRole(auth.user) === "viewer") return NextResponse.json({ error: "Viewers can't change documents" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const action = b.action;
  if (!["archive", "unarchive", "delete"].includes(action)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const ids: string[] = Array.isArray(b.ids) ? [...new Set(b.ids.filter((x: unknown) => typeof x === "string"))].slice(0, 500) as string[] : [];
  const done: string[] = [], skipped: { id: string; number: string; reason: string }[] = [];
  for (const id of ids) {
    const cur = getInvoice(id);
    if (!cur || !canSeeInvoice(auth.user, cur)) continue;
    const why = action === "archive" ? archiveBlock(cur) : action === "delete" ? deleteBlock(cur, auth.user.role === "admin") : null;
    if (why) { skipped.push({ id, number: cur.number, reason: why }); continue; }
    if (action === "delete") removeInvoice(id); else setArchived(id, action === "archive");
    audit(auth.user.id, `${cur.type}.${action}`, cur.number);
  logOnLead(cur, auth.user.id, action);
    done.push(id);
  }
  return NextResponse.json({ done, skipped });
}
