import { NextRequest, NextResponse, connection } from "next/server";
import { requireInvoiceUser, invoiceRole } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { cleanSavedItem, savedItems } from "@/lib/invoice-items";

/** ?q= — saved items, most used first. Everyone in Invoicing can pick from them. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ items: savedItems.list(req.nextUrl.searchParams.get("q") ?? "") });
}

/** Accountants and admins look after the item list. */
export async function POST(req: NextRequest) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  if (invoiceRole(auth.user) !== "accountant") return NextResponse.json({ error: "Only an accountant or admin can add saved items" }, { status: 403 });
  const v = cleanSavedItem(await req.json().catch(() => ({})));
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  if (savedItems.findByName(v.value.name)) return NextResponse.json({ error: `“${v.value.name}” is already saved` }, { status: 409 });
  const it = savedItems.create(v.value);
  audit(auth.user.id, "invoice.item.create", it.name);
  return NextResponse.json(it, { status: 201 });
}
