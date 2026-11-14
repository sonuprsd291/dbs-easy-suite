import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, invoiceRole } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { cleanSavedItem, savedItems } from "@/lib/invoice-items";

type Ctx = { params: Promise<{ id: string }> };

function guard(req: NextRequest) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth;
  if (invoiceRole(auth.user) !== "accountant") return { error: NextResponse.json({ error: "Only an accountant or admin can change saved items" }, { status: 403 }) };
  return auth;
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = guard(req);
  if ("error" in auth) return auth.error;
  const id = (await params).id;
  if (!savedItems.get(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const v = cleanSavedItem(await req.json().catch(() => ({})));
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const same = savedItems.findByName(v.value.name);
  if (same && same.id !== id) return NextResponse.json({ error: `“${v.value.name}” is already saved` }, { status: 409 });
  const it = savedItems.update(id, v.value);
  audit(auth.user.id, "invoice.item.update", v.value.name);
  return NextResponse.json(it);
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = guard(req);
  if ("error" in auth) return auth.error;
  const it = savedItems.get((await params).id);
  if (!it) return NextResponse.json({ error: "Not found" }, { status: 404 });
  savedItems.remove(it.id);
  audit(auth.user.id, "invoice.item.delete", it.name);
  return NextResponse.json({ ok: true });
}
