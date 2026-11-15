/**
 * Free GSTIN checks that need no API: what the number itself says (state, PAN, kind of taxpayer),
 * whether its check digit is right, and reading the text copied from the GST portal's search page.
 * Pure functions, used by the screens and the API.
 */
import { GST_STATES } from "@/lib/gst";

const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const FORMAT = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The 15th character a GSTIN should end with (GSTN's check-digit rule). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = CHARS.indexOf(first14[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}

/** The 4th character of the PAN (6th of the GSTIN) says what kind of taxpayer it is. */
const ENTITY: Record<string, string> = {
  P: "Individual / proprietor", C: "Company", H: "HUF", F: "Firm / LLP", A: "Association of persons", T: "Trust",
  B: "Body of individuals", L: "Local authority", J: "Artificial juridical person", G: "Government",
};

export type GstinInfo = {
  gstin: string; ok: boolean; error: string; state: string; stateName: string; pan: string; entity: string; registrationNo: string;
};

export function decodeGstin(input: string): GstinInfo {
  const gstin = input.trim().toUpperCase();
  const base = { gstin, ok: false, error: "", state: "", stateName: "", pan: "", entity: "", registrationNo: "" };
  if (!FORMAT.test(gstin)) return { ...base, error: "A GSTIN is 15 characters, like 27ABCDE1234F1Z5." };
  const st = GST_STATES.find((s) => s.code === gstin.slice(0, 2));
  const info = { ...base, state: st?.code ?? "", stateName: st?.name ?? "", pan: gstin.slice(2, 12), entity: ENTITY[gstin[5]] ?? "", registrationNo: gstin[12] };
  if (!st) return { ...info, error: `${gstin.slice(0, 2)} isn't a GST state code. Check the first two digits.` };
  if (gstinCheckChar(gstin) !== gstin[14]) return { ...info, error: "This GSTIN has a typo: its last character doesn't match the rest." };
  return { ...info, ok: true };
}

/** Same shape the paid lookup returns, so every form fills the same way. */
export type GstDetails = {
  gstin: string; legalName: string; tradeName: string; status: string; type: string; constitution: string; registeredOn: string;
  pan: string; address: string; building: string; street: string; locality: string; city: string; district: string; state: string; stateName: string; pincode: string;
};

const LABELS: [keyof GstDetails | "pp", RegExp][] = [
  ["legalName", /^legal name of business/i],
  ["tradeName", /^trade name/i],
  ["registeredOn", /^(effective )?date of registration/i],
  ["constitution", /^constitution of business/i],
  ["status", /^gstin\s*\/\s*uin status|^gstin status|^status/i],
  ["type", /^taxpayer type/i],
  ["pp", /^principal place of business/i],
];
const title = (x: string) => (x === x.toUpperCase() && /[A-Z]{3}/.test(x) ? x.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Llp|Opc|Huf)\b/g, (m) => m.toUpperCase()) : x);

/**
 * Read the details copied from services.gst.gov.in → Search Taxpayer (select the result, copy, paste).
 * Labels may be followed by the value on the same line ("Trade Name: ABC") or on the next line.
 */
export function parsePortalText(text: string, gstinInput: string): GstDetails | null {
  const info = decodeGstin(gstinInput);
  const lines = text.replace(/\r/g, "").split(/\n|\t/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const got: Partial<Record<keyof GstDetails | "pp", string>> = {};
  for (let i = 0; i < lines.length; i++) {
    for (const [k, re] of LABELS) {
      if (got[k] || !re.test(lines[i])) continue;
      const m = lines[i].match(re)!;
      let v = lines[i].slice(m[0].length).replace(/^\s*[:\-–]?\s*/, "").trim();
      if (!v && lines[i + 1] && !LABELS.some(([, r]) => r.test(lines[i + 1]))) v = lines[i + 1];
      got[k] = v;
    }
  }
  const legalName = title(got.legalName ?? ""), tradeName = title(got.tradeName ?? "");
  if (!legalName && !tradeName) return null;
  let address = got.pp ?? "";
  const pincode = address.match(/\b\d{6}\b/)?.[0] ?? "";
  if (pincode) address = address.replace(new RegExp(`[,\\s-]*${pincode}\\s*$`), "");
  if (info.stateName) address = address.replace(new RegExp(`[,\\s]*${info.stateName}\\s*$`, "i"), "");
  const parts = address.replace(/[,\s]+$/, "").split(/\s*,\s*/).filter(Boolean).map(title);
  const city = parts.length >= 3 ? parts.pop()! : "";
  address = parts.join(", ");
  return {
    gstin: info.gstin, legalName, tradeName, status: got.status ?? "", type: got.type ?? "", constitution: got.constitution ?? "", registeredOn: got.registeredOn ?? "",
    pan: info.pan, address, building: "", street: "", locality: "", city, district: city, state: info.state, stateName: info.stateName, pincode,
  };
}

/** The GST portal's free public search (the person types the captcha there themselves). */
export const GST_PORTAL_SEARCH = "https://services.gst.gov.in/services/searchtp";
