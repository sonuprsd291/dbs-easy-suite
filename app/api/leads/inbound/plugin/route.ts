/**
 * Updates for the DBS Easy Form WordPress plugin, served by each client's own CRM. Auth: X-CRM-Key (same key as /api/leads/inbound),
 * or an admin's session (the download button in Settings → Website & tracking).
 * GET → { name, slug, version, requires, tested, requiresPhp, changelog, download }   GET ?download=1 → the plugin zip
 * The zip and its details live in integrations/wordpress/dbs-easy-form/ and ship with every CRM update.
 */
import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { keyMatches } from "@/lib/inbound";
import { clientIp, isRateLimited, getSessionUser, recordFailure } from "@/lib/auth";
import { acceptsIncoming } from "@/lib/licence";

const DIR = path.join(/*turbopackIgnore: true*/ process.cwd(), "integrations", "wordpress", "dbs-easy-form");

type Info = { version: string; requires?: string; tested?: string; requiresPhp?: string; changelog?: string };

function readInfo(): Info | null {
  try {
    const j = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ path.join(DIR, "plugin.json"), "utf8")) as Info;
    return typeof j.version === "string" && /^\d+(\.\d+){1,3}$/.test(j.version) ? j : null;
  } catch {
    return null;
  }
}

function gate(req: NextRequest) {
  if (!acceptsIncoming("crm")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const key = req.headers.get("x-crm-key");
  if (!key && getSessionUser(req)?.role === "admin") return null;
  const k = `inbound|${clientIp(req)}`;
  if (isRateLimited(k, 10)) return NextResponse.json({ error: "Try again later" }, { status: 429 });
  if (keyMatches(key)) return null;
  recordFailure(k);
  return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 });
}

export async function GET(req: NextRequest) {
  const denied = gate(req);
  if (denied) return denied;
  const info = readInfo();
  if (!info) return NextResponse.json({ error: "No plugin package on this CRM" }, { status: 404 });
  if (req.nextUrl.searchParams.get("download")) {
    let buf: Buffer;
    try {
      buf = fs.readFileSync(/*turbopackIgnore: true*/ path.join(DIR, "dbs-easy-forms.zip"));
    } catch {
      return NextResponse.json({ error: "No plugin package on this CRM" }, { status: 404 });
    }
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="dbs-easy-forms-${info.version}.zip"`,
        "Content-Length": String(buf.length),
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.json({
    name: "DBS Easy Form",
    slug: "dbs-easy-forms",
    version: info.version,
    requires: info.requires ?? "6.0",
    tested: info.tested ?? "",
    requiresPhp: info.requiresPhp ?? "7.4",
    changelog: info.changelog ?? "",
    download: "/api/leads/inbound/plugin?download=1", // relative: the plugin joins it to the CRM address it already uses
  }, { headers: { "Cache-Control": "no-store" } });
}
