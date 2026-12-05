import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { items } from "@/lib/inventory-db";
import { brands, materials, packs, plants, plantSettings, products, type PlantRule } from "@/lib/packs/bottling/db";
import { bad, requirePlant } from "@/lib/packs/bottling/access";
import { PRESETS, TERM_KEYS } from "@/lib/packs/bottling/terms";

const s = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Plant setup: { action, ...fields }. Owner and Plant Head. */
export async function POST(req: NextRequest) {
  const a = requirePlant(req, "setup");
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const done = (r: unknown, what: string) => { if (typeof r === "string") return bad(r); audit(a.user.id, `bottling.${b.action}`, what); return NextResponse.json(r ?? { ok: true }); };
  switch (b.action) {
    case "brand": return done(brands.save({ id: s(b.id, 40) || undefined, name: s(b.name, 80), party: s(b.party, 160) || null, kind: s(b.kind, 20), active: b.active !== false }), s(b.name));
    case "material": return done(materials.create({ kind: (["sleeve", "cap", "box", "other"].includes(String(b.kind)) ? b.kind : "other") as "sleeve", brandId: s(b.brandId, 40) || null, sizeMl: Number(b.sizeMl) || null,
      capType: s(b.capType, 60) || null, name: s(b.name, 200) || undefined, clientSupplied: !!b.clientSupplied, reorderLevel: Number(b.reorderLevel) || 0, costRate: Math.round(Number(b.costRate) || 0), unit: s(b.unit, 12) || null }), s(b.name) || String(b.kind));
    case "recipe": {
      const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 30).map((l: Record<string, unknown>) => ({ itemId: s(l?.itemId, 40), qty: Number(l?.qty), per: (l?.per === "pack" ? "pack" : "unit") as "unit" | "pack" })).filter((l) => l.itemId);
      return done(products.setRecipe(s(b.productId, 40), lines), "recipe");
    }
    case "pack": return done(packs.create({ name: s(b.name, 80), perBox: Number(b.perBox), boxItemId: s(b.boxItemId, 40) || null, boxName: s(b.boxName, 200) || undefined }), s(b.name));
    case "product": return done(products.create({ brandId: s(b.brandId, 40), sizeMl: Number(b.sizeMl), packId: s(b.packId, 40), sleeveItemId: s(b.sleeveItemId, 40) || null, capItemId: s(b.capItemId, 40) || null,
      mrp: Math.round(Number(b.mrp) || 0), wastePct: b.wastePct === "" || b.wastePct === null || b.wastePct === undefined ? null : Number(b.wastePct), name: s(b.name, 200) || undefined }), "product");
    case "productUpdate": return done(products.update(s(b.id, 40), { sleeveItemId: b.sleeveItemId === undefined ? undefined : s(b.sleeveItemId, 40) || null, capItemId: b.capItemId === undefined ? undefined : s(b.capItemId, 40) || null,
      mrp: b.mrp === undefined ? undefined : Math.round(Number(b.mrp) || 0), wastePct: b.wastePct === undefined ? undefined : b.wastePct === "" || b.wastePct === null ? null : Number(b.wastePct) }), "product");
    case "reorder": { const it = items.get(s(b.itemId, 40)); if (!it) return bad("Not found"); items.update(it.id, { ...it, reorderLevel: Math.max(0, Number(b.reorderLevel) || 0), supplierId: s(b.supplierId, 40) || it.supplierId }); return done(null, it.name); }
    case "plantCode": plants.setCode(s(b.locationId, 40), s(b.code, 6)); return done(null, s(b.code));
    case "userPlants": if (a.role !== "owner") return bad("Only the owner sets who works where", 403); plants.setForUser(s(b.userId, 40), Array.isArray(b.plants) ? b.plants.map(String).slice(0, 50) : []); return done(null, s(b.userId));
    case "settings": {
      if (a.role !== "owner") return bad("Only the owner changes the plant rules", 403);
      const cur = plantSettings(); const set: Record<string, string> = {};
      const n = (k: string, v: unknown, lo: number, hi: number) => { const x = Number(v); if (v !== undefined && Number.isFinite(x) && x >= lo && x <= hi) set[k] = String(x); };
      n("bottling.wasteAlertPct", b.wasteAlertPct, 0, 100); n("bottling.wasteAllowPct", b.wasteAllowPct, 0, 50); n("bottling.backdateDays", b.backdateDays, 0, 365); n("bottling.editHours", b.editHours, 0, 720);
      if (Array.isArray(b.sizes)) set["bottling.sizes"] = JSON.stringify([...new Set(b.sizes.map(Number).filter((x) => Number.isInteger(x) && x > 0 && x < 100000))].sort((x, y) => x - y));
      if (Array.isArray(b.capTypes)) set["bottling.capTypes"] = JSON.stringify([...new Set(b.capTypes.map((x) => s(x, 60)).filter(Boolean))]);
      if (typeof b.batchPrefix === "string") set["bottling.batchPrefix"] = s(b.batchPrefix, 6).toUpperCase() || cur.batchPrefix;
      if (typeof b.lots === "boolean") set["bottling.lots"] = b.lots ? "1" : "0";
      if (typeof b.qc === "boolean") set["bottling.qc"] = b.qc ? "1" : "0";
      if (typeof b.simple === "boolean") set["bottling.simple"] = b.simple ? "1" : "0";
      n("bottling.perBox", b.perBox, 1, 1000);
      const boxSizes = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((x) => Number.isInteger(x) && x > 0 && x <= 1000))] : []);
      if (Array.isArray(b.perBoxes) && boxSizes(b.perBoxes).length) { set["bottling.perBoxes"] = JSON.stringify(boxSizes(b.perBoxes)); set["bottling.perBox"] = String(boxSizes(b.perBoxes)[0]); }
      // Kind of business: its words, sizes and closure types (existing lists are kept, the preset's are added)
      const pr = typeof b.preset === "string" ? PRESETS.find((x) => x.id === b.preset) : null;
      if (pr && pr.id !== cur.preset) {
        set["bottling.preset"] = pr.id; set["bottling.terms"] = "{}";
        if (!Array.isArray(b.sizes)) set["bottling.sizes"] = JSON.stringify([...new Set([...cur.sizes, ...pr.sizes])].sort((x, y) => x - y));
        if (!Array.isArray(b.capTypes)) set["bottling.capTypes"] = JSON.stringify([...new Set([...cur.capTypes, ...pr.capTypes])]);
      }
      if (b.terms && typeof b.terms === "object") {
        const base = (pr ?? PRESETS.find((x) => x.id === cur.preset) ?? PRESETS[0]).terms;
        const t = b.terms as Record<string, unknown>;
        // Only words that differ from the preset are stored, so a later preset change isn't fighting old overrides
        set["bottling.terms"] = JSON.stringify(Object.fromEntries(TERM_KEYS.map((k) => [k, s(t[k], 30)]).filter(([k, v]) => v && v !== base[k as keyof typeof base])));
      }
      db.settings.setMany(set);
      return done(plantSettings(), Object.keys(set).join(", "));
    }
    case "plantRules": {
      // One plant's own sizes, cap types, bottles per box and wastage alert; a blank field = same as all plants
      if (a.role !== "owner") return bad("Only the owner changes the plant rules", 403);
      const loc = s(b.locationId, 40);
      if (!plants.list().some((p) => p.id === loc)) return bad("Choose the plant");
      const r: PlantRule = {};
      if (Array.isArray(b.sizes)) { const v = [...new Set(b.sizes.map(Number).filter((x) => Number.isInteger(x) && x > 0 && x < 100000))].sort((x, y) => x - y); if (v.length) r.sizes = v; }
      if (Array.isArray(b.capTypes)) { const v = [...new Set(b.capTypes.map((x) => s(x, 60)).filter(Boolean))]; if (v.length) r.capTypes = v; }
      const n = (v: unknown, lo: number, hi: number) => { if (v === "" || v === null || v === undefined) return undefined; const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : NaN; };
      const wa = n(b.wasteAlertPct, 0, 100);
      if (Number.isNaN(wa)) return bad("Wastage alert must be between 0 and 100");
      if (Array.isArray(b.perBoxes)) { const v = [...new Set(b.perBoxes.map(Number).filter((x) => Number.isInteger(x) && x > 0 && x <= 1000))]; if (v.length) r.perBoxes = v; }
      if (wa !== undefined) r.wasteAlertPct = wa;
      const all = { ...plantSettings().plantRules };
      if (Object.keys(r).length) all[loc] = r; else delete all[loc];
      db.settings.set("bottling.plantRules", JSON.stringify(all));
      return done(plantSettings(), `plant rules ${loc}`);
    }
    case "generate": {
      // Quick start: a sleeve SKU for every brand × size, and a cap SKU for every cap type, that don't exist yet
      const st = plantSettings(); const have = materials.list(); const made: string[] = [];
      const sizes = Array.isArray(b.sizes) ? b.sizes.map(Number) : st.sizes;
      for (const br of brands.list().filter((x) => x.kind !== "generic")) for (const ml of sizes) {
        if (have.some((m) => m.kind === "sleeve" && m.brandId === br.id && m.sizeMl === ml)) continue;
        if (Array.isArray(b.brandIds) && !b.brandIds.includes(br.id)) continue;
        const r = materials.create({ kind: "sleeve", brandId: br.id, sizeMl: ml }); if (typeof r !== "string") made.push(r.name);
      }
      for (const c of st.capTypes) { if (have.some((m) => m.kind === "cap" && m.capType === c)) continue; const r = materials.create({ kind: "cap", capType: c }); if (typeof r !== "string") made.push(r.name); }
      return done({ made }, `${made.length} materials`);
    }
  }
  return bad("Unknown action");
}
