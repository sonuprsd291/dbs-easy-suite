/** Units for invoice lines (GST "UQC" style). A bare number isn't a unit (it was usually the quantity typed in the wrong box). */
export const UNITS = ["nos", "pcs", "hrs", "days", "months", "years", "kg", "g", "ltr", "ml", "mtr", "sqft", "box", "set", "pack", "pair", "unit", "job", "visit", "session"];
export const cleanUnit = (u: string | null | undefined): string | null => {
  const v = (u ?? "").trim().slice(0, 20);
  return v && /[a-z]/i.test(v) ? v : null;
};
