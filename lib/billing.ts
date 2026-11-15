/**
 * Billing details: the same set for a person (Contact) and a business (Company), so either can be
 * invoiced with everything filled in. Pure functions only (used by the API and the screens).
 */
import { GST_STATES, stateFromGstin, validGstin } from "@/lib/gst";

export const BILLING_KEYS = [
  "billingName", "gstin", "pan", "billingAddress", "billingCity", "billingState", "billingPincode", "billingCountry", "shippingAddress",
] as const;
export type BillingKey = (typeof BILLING_KEYS)[number];
export type Billing = Partial<Record<BillingKey, string | null>>;

const LIMITS: Record<BillingKey, number> = {
  billingName: 200, gstin: 15, pan: 10, billingAddress: 500, billingCity: 80, billingState: 2, billingPincode: 10, billingCountry: 60, shippingAddress: 500,
};

/** PAN is the 3rd–12th characters of a GSTIN. */
export const panFromGstin = (g: string | null | undefined) => (g && validGstin(g) ? g.slice(2, 12) : "");
export const validPan = (p: string) => /^[A-Z]{5}\d{4}[A-Z]$/.test(p);

/**
 * Check and tidy billing details from a form or API body. Only keys present are returned (undefined =
 * leave as is, null = clear). A GSTIN fills in the state and PAN when those are empty.
 */
export function cleanBilling(b: Record<string, unknown>): { value: Billing } | { error: string } {
  const v: Billing = {};
  for (const k of BILLING_KEYS) {
    if (b[k] === undefined) continue;
    const raw = typeof b[k] === "string" ? (b[k] as string).trim() : "";
    v[k] = raw ? raw.slice(0, LIMITS[k]) : null;
  }
  if (v.gstin) { v.gstin = v.gstin.toUpperCase().replace(/\s/g, ""); if (!validGstin(v.gstin)) return { error: "GSTIN doesn't look right (15 characters, e.g. 29ABCDE1234F1Z5)" }; }
  if (v.pan) { v.pan = v.pan.toUpperCase().replace(/\s/g, ""); if (!validPan(v.pan)) return { error: "PAN doesn't look right (10 characters, e.g. ABCDE1234F)" }; }
  if (v.billingPincode) { v.billingPincode = v.billingPincode.replace(/\s/g, ""); if (!/^[0-9A-Za-z-]{3,10}$/.test(v.billingPincode)) return { error: "PIN code doesn't look right" }; }
  if (v.billingState && !GST_STATES.some((s) => s.code === v.billingState)) return { error: "Unknown state" };
  if (v.gstin) {
    if (v.billingState === undefined || v.billingState === null) v.billingState = stateFromGstin(v.gstin) || null;
    if (v.pan === undefined || v.pan === null) v.pan = panFromGstin(v.gstin) || null;
  }
  return { value: v };
}

/** The address block printed on an invoice: street, "City - PIN", "State, Country". */
export function billingAddressText(x: Billing): string {
  const state = GST_STATES.find((s) => s.code === x.billingState)?.name ?? "";
  const country = x.billingCountry && !/^india$/i.test(x.billingCountry) ? x.billingCountry : "";
  return [
    x.billingAddress ?? "",
    [x.billingCity, x.billingPincode].filter(Boolean).join(" - "),
    [state, country].filter(Boolean).join(", "),
  ].map((l) => l.trim()).filter(Boolean).join("\n");
}

export const hasBilling = (x: Billing) => BILLING_KEYS.some((k) => !!x[k]);
