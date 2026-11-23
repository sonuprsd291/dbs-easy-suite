const FIELDS = ["to", "cc", "bcc"] as const;
export type RecipientField = typeof FIELDS[number];
export type RecipientInput = Partial<Record<RecipientField, unknown>>;
export const MAX_INVOICE_RECIPIENTS = 10;

export function parseInvoiceRecipients(input: RecipientInput) {
  const recipients: Record<RecipientField, string[]> = { to: [], cc: [], bcc: [] };
  const seen = new Set<string>();
  for (const field of FIELDS) {
    const value = input[field];
    if (value == null || value === "") continue;
    if (typeof value !== "string" || value.length > 3000) return { error: "Enter valid email addresses." };
    for (const part of value.split(/[,;\r\n]/)) {
      const address = part.trim();
      if (!address) continue;
      const [local] = address.split("@");
      if (address.length > 254 || local.length > 64 || !/^[A-Z0-9!#$%&'*+/=?^_{}|~-]+(?:\.[A-Z0-9!#$%&'*+/=?^_{}|~-]+)*@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i.test(address)) {
        return { error: "Enter valid email addresses separated by commas, semicolons, or new lines." };
      }
      const key = address.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (seen.size > MAX_INVOICE_RECIPIENTS) return { error: "Use up to " + MAX_INVOICE_RECIPIENTS + " recipients per email." };
      recipients[field].push(address);
    }
  }
  return seen.size ? { recipients } : { error: "Enter at least one email address." };
}
