import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import path from "path";
import { MAX_HEADER_BYTES, createWaTemplate, listWaTemplates, type NewTemplate, type WaButton } from "@/lib/wa-templates";

/** Templates from your WhatsApp Business account (any signed-in user, so pickers can show approved ones). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    return NextResponse.json(await listWaTemplates());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not load templates" }, { status: (e as { status?: number }).status ?? 502 });
  }
}

/** Admin: submit a new template to Meta for approval. JSON, or multipart (`data` = JSON, `file` = header image/video/document). */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  let b: Record<string, unknown> = {};
  let file: File | null = null;
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    try { b = JSON.parse(form?.get("data")?.toString() ?? "{}"); } catch { b = {}; }
    const f = form?.get("file");
    file = f && typeof f !== "string" ? f : null;
  } else b = await req.json().catch(() => ({}));
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const name = str(b.name, 100).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  const body = str(b.body, 1024);
  if (!name || !body) return NextResponse.json({ error: "Name and message are required" }, { status: 400 });
  const language = typeof b.language === "string" && /^[a-z]{2}(_[A-Z]{2})?$/.test(b.language) ? b.language : "en";
  const category = b.category === "UTILITY" ? "UTILITY" : "MARKETING";
  const examples = Array.isArray(b.examples) ? b.examples.slice(0, 10).map((x: unknown) => String(x ?? "").slice(0, 100)) : [];

  let header: NewTemplate["header"];
  const fmt = str(b.headerFormat, 10);
  if (fmt === "TEXT") {
    const text = str(b.headerText, 60);
    if (!text) return NextResponse.json({ error: "Enter the header text" }, { status: 400 });
    header = { format: "TEXT", text };
  } else if (fmt === "IMAGE" || fmt === "VIDEO" || fmt === "DOCUMENT") {
    if (!file) return NextResponse.json({ error: `Choose the ${fmt.toLowerCase()} for the header` }, { status: 400 });
    if (!file.size) return NextResponse.json({ error: "Choose a file that isn’t empty" }, { status: 400 });
    const mime = (file.type || "").toLowerCase();
    const okMime = fmt === "IMAGE" ? ["image/jpeg", "image/png"] : fmt === "VIDEO" ? ["video/mp4", "video/3gpp"] : ["application/pdf"];
    if (!okMime.includes(mime)) return NextResponse.json({ error: fmt === "IMAGE" ? "Header image must be a JPG or PNG" : fmt === "VIDEO" ? "Header video must be an MP4" : "Header document must be a PDF" }, { status: 400 });
    if (file.size > MAX_HEADER_BYTES[fmt]) return NextResponse.json({ error: `That file is too big (max ${MAX_HEADER_BYTES[fmt] / 1024 / 1024} MB)` }, { status: 413 });
    header = { format: fmt, file: { buf: Buffer.from(await file.arrayBuffer()), mime, name: path.basename(file.name).slice(0, 120) || "header" } };
  }

  const footer = str(b.footer, 60) || undefined;
  const buttons: WaButton[] = [];
  for (const x of (Array.isArray(b.buttons) ? b.buttons : []).slice(0, 3) as Record<string, unknown>[]) {
    const text = str(x.text, 25);
    if (!text) continue;
    if (x.type === "URL") {
      const url = str(x.url, 2000);
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ error: "Button links must start with http:// or https://" }, { status: 400 });
      buttons.push({ type: "URL", text, url });
    } else if (x.type === "PHONE_NUMBER") {
      const phone = str(x.phone, 20).replace(/[^\d+]/g, "");
      if (phone.replace(/\D/g, "").length < 8) return NextResponse.json({ error: "Enter the phone number with country code for the call button" }, { status: 400 });
      buttons.push({ type: "PHONE_NUMBER", text, phone });
    } else buttons.push({ type: "QUICK_REPLY", text });
  }
  try {
    const r = await createWaTemplate({ name, language, category, body, examples, header, footer, buttons });
    audit(auth.user.id, "wa.template.create", name);
    return NextResponse.json({ ...r, name }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Meta rejected the template" }, { status: (e as { status?: number }).status ?? 502 });
  }
}
