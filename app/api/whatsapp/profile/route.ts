import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { getWaProfile, updateWaProfile } from "@/lib/wa-profile";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  try { return NextResponse.json(await getWaProfile()); }
  catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not reach WhatsApp" }, { status: (e as { status?: number }).status ?? 502 }); }
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : undefined);
  const websites = Array.isArray(b.websites) ? b.websites.map((w: unknown) => String(w ?? "").trim()).filter(Boolean) : undefined;
  if (websites?.some((w: string) => !/^https?:\/\/\S+$/i.test(w))) return NextResponse.json({ error: "Websites must start with http:// or https://" }, { status: 400 });
  try {
    await updateWaProfile({ about: str(b.about), description: str(b.description), email: str(b.email), address: str(b.address), vertical: str(b.vertical), websites });
    audit(auth.user.id, "whatsapp.profile", "Updated WhatsApp business profile");
    return NextResponse.json({ ok: true });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Update failed" }, { status: (e as { status?: number }).status ?? 502 }); }
}
