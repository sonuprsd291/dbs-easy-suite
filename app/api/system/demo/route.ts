import { NextRequest, NextResponse } from "next/server";
import db, { getDb } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";

const NAMES = [
  ["Aarav Mehta", "Mehta Traders", "meta", "Summer Offer"], ["Diya Kapoor", "Kapoor Interiors", "google", "Brand Search"],
  ["Rohan Iyer", "Iyer & Sons", "meta", "Summer Offer"], ["Sana Khan", "Khan Boutique", "form", ""],
  ["Vikram Rao", "Rao Logistics", "google", "Brand Search"], ["Neha Joshi", "Joshi Clinic", "whatsapp", ""],
  ["Karan Malhotra", "KM Autos", "meta", "Retarget"], ["Isha Verma", "Verma Foods", "manual", ""],
  ["Arjun Nair", "Nair Estates", "google", "Generic"], ["Meera Shah", "Shah Jewellers", "meta", "Retarget"],
  ["Rahul Gupta", "Gupta Electricals", "form", ""], ["Pooja Desai", "Desai Studio", "whatsapp", ""],
];

/** Admin: add (POST) or remove (DELETE) sample leads so a new install can be explored. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const stages = db.stage.findMany().filter((s) => s.type !== "lost");
  const people = db.user.findAll().filter((u) => u.active);
  NAMES.forEach(([name, company, source, campaign], i) => {
    const phone = `+91 98${String(10000000 + i * 37171).slice(0, 8)}`;
    const l = db.lead.create({
      name, company, phone, email: `${name.split(" ")[0].toLowerCase()}@example.com`, source: "manual",
      value: [15000, 42000, 8000, 120000, 26000][i % 5], stageId: stages[i % stages.length]?.id ?? "new",
      assignedTo: people.length ? people[i % people.length].id : null, utmCampaign: campaign || null,
    });
    getDb().prepare("UPDATE Lead SET source = ?, createdAt = ?, updatedAt = ?, isDemo = 1 WHERE id = ?")
      .run(source, new Date(Date.now() - (i % 20) * 864e5).toISOString(), new Date().toISOString(), l.id);
  });
  audit(auth.user.id, "demo.add", `${NAMES.length} sample leads`);
  return NextResponse.json({ added: NAMES.length }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const ids = db.query<{ id: string }>("SELECT id FROM Lead WHERE isDemo = 1");
  for (const l of ids) db.lead.delete(l.id);
  audit(auth.user.id, "demo.remove", `${ids.length} sample leads`);
  return NextResponse.json({ removed: ids.length });
}

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ count: db.query<{ n: number }>("SELECT COUNT(*) AS n FROM Lead WHERE isDemo = 1")[0]?.n ?? 0 });
}

