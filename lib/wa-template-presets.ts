export type WaPresetScope = "crm" | "invoice";

type WaPreset = {
  name: string;
  title: string;
  scope: WaPresetScope;
  use: string;
  body: string;
  variables: { label: string; example: string; value: string }[];
  category: "UTILITY" | "MARKETING";
};

export const WA_TEMPLATE_PRESETS: WaPreset[] = [
  {
    name: "enquiry_received", title: "Enquiry received", scope: "crm", category: "UTILITY",
    use: "Confirm receipt of a customer’s enquiry.",
    body: "Hi {{1}}, we received the enquiry you submitted. Our team is reviewing your request and will reply with an update. Thank you.",
    variables: [{ label: "Customer name", example: "Riya Sharma", value: "{{name}}" }],
  },
  {
    name: "enquiry_stage_update", title: "Enquiry status update", scope: "crm", category: "UTILITY",
    use: "When a customer’s enquiry moves to a stage you want to share.",
    body: "Hi {{1}}, here is an update on the enquiry you submitted. The current status is {{2}}. Reply if you have a question about your request.",
    variables: [
      { label: "Customer name", example: "Riya Sharma", value: "{{name}}" },
      { label: "New stage", example: "Quote in preparation", value: "{{stage}}" },
    ],
  },
  {
    name: "enquiry_follow_up", title: "Lead follow-up", scope: "crm", category: "MARKETING",
    use: "Check in with a lead who opted in to marketing messages.",
    body: "Hi {{1}}, are you still interested in discussing your enquiry with our team? Reply if you’d like to continue the conversation.",
    variables: [{ label: "Customer name", example: "Riya Sharma", value: "{{name}}" }],
  },
  {
    name: "quote_available", title: "Quote ready", scope: "invoice", category: "UTILITY",
    use: "When a requested quote is sent. The link needs the workspace’s public URL.",
    body: "Hi {{1}}, the quote you requested is ready. Your quote reference is {{2}}. View the quote here: {{3}}. Reply with any questions about this quote.",
    variables: [
      { label: "Customer name", example: "Riya Sharma", value: "{{customer}}" },
      { label: "Quote number", example: "QT-1042", value: "{{number}}" },
      { label: "Quote link", example: "https://billing.example.com/i/sample-quote", value: "{{link}}" },
    ],
  },
  {
    name: "invoice_available", title: "Invoice ready", scope: "invoice", category: "UTILITY",
    use: "When an invoice is sent. The link needs the workspace’s public URL.",
    body: "Hi {{1}}, invoice {{2}} for your purchase is ready. The invoice total is {{3}}. View it here: {{4}}. Reply if you have a billing question.",
    variables: [
      { label: "Customer name", example: "Riya Sharma", value: "{{customer}}" },
      { label: "Invoice number", example: "INV-1042", value: "{{number}}" },
      { label: "Invoice total", example: "₹2,360.00", value: "{{total}}" },
      { label: "Invoice link", example: "https://billing.example.com/i/sample-invoice", value: "{{link}}" },
    ],
  },
  {
    name: "invoice_due_reminder", title: "Payment due reminder", scope: "invoice", category: "UTILITY",
    use: "When an invoice is due soon or overdue.",
    body: "Hi {{1}}, this is a reminder about invoice {{2}}. The outstanding balance is {{3}}. The due date on the invoice is {{4}}. Reply if you have a billing question.",
    variables: [
      { label: "Customer name", example: "Riya Sharma", value: "{{customer}}" },
      { label: "Invoice number", example: "INV-1042", value: "{{number}}" },
      { label: "Outstanding balance", example: "₹2,360.00", value: "{{balance}}" },
      { label: "Invoice due date", example: "18 Dec 2026", value: "{{due_date}}" },
    ],
  },
  {
    name: "invoice_paid_confirmation", title: "Invoice paid", scope: "invoice", category: "UTILITY",
    use: "When an invoice is fully paid.",
    body: "Hi {{1}}, we’ve received full payment for invoice {{2}}. There is no balance outstanding on this invoice. Thank you.",
    variables: [
      { label: "Customer name", example: "Riya Sharma", value: "{{customer}}" },
      { label: "Invoice number", example: "INV-1042", value: "{{number}}" },
    ],
  },
  {
    name: "invoice_overdue_reminder", title: "Overdue invoice reminder", scope: "invoice", category: "UTILITY",
    use: "A week or more after an invoice's due date.",
    body: "Hi {{1}}, invoice {{2}} has an outstanding balance of {{3}} and was due on {{4}}. You can view the invoice here: {{5}}. Reply if you have a billing question.",
    variables: [
      { label: "Customer name", example: "Riya Sharma", value: "{{customer}}" },
      { label: "Invoice number", example: "INV-1042", value: "{{number}}" },
      { label: "Outstanding balance", example: "₹2,360.00", value: "{{balance}}" },
      { label: "Invoice due date", example: "18 Dec 2026", value: "{{due_date}}" },
      { label: "Invoice link", example: "https://billing.example.com/i/sample-invoice", value: "{{link}}" },
    ],
  },
  {
    name: "payment_received_receipt", title: "Payment received", scope: "invoice", category: "UTILITY",
    use: "Each time you record a payment against an invoice.",
    body: "Hi {{1}}, we’ve received your payment towards invoice {{2}}. The balance remaining on this invoice is {{3}}. Thank you.",
    variables: [
      { label: "Customer name", example: "Riya Sharma", value: "{{customer}}" },
      { label: "Invoice number", example: "INV-1042", value: "{{number}}" },
      { label: "Balance remaining", example: "₹1,180.00", value: "{{balance}}" },
    ],
  },
  {
    name: "quote_follow_up", title: "Quote follow-up", scope: "invoice", category: "UTILITY",
    use: "A few days after sending a quote the customer asked for.",
    body: "Hi {{1}}, this is a follow-up on quote {{2}} for {{3}} that you requested. You can view and accept the quote here: {{4}}. Reply with any questions about this quote.",
    variables: [
      { label: "Customer name", example: "Riya Sharma", value: "{{customer}}" },
      { label: "Quote number", example: "QT-1042", value: "{{number}}" },
      { label: "Quote total", example: "₹2,360.00", value: "{{total}}" },
      { label: "Quote link", example: "https://billing.example.com/i/sample-quote", value: "{{link}}" },
    ],
  },
  {
    name: "quote_expiry_reminder", title: "Quote about to expire", scope: "invoice", category: "UTILITY",
    use: "Before a quote's valid-till date.",
    body: "Hi {{1}}, quote {{2}} for {{3}} is valid till {{4}}. You can view and accept the quote here: {{5}}. Reply with any questions about this quote.",
    variables: [
      { label: "Customer name", example: "Riya Sharma", value: "{{customer}}" },
      { label: "Quote number", example: "QT-1042", value: "{{number}}" },
      { label: "Quote total", example: "₹2,360.00", value: "{{total}}" },
      { label: "Valid till", example: "18 Dec 2026", value: "{{due_date}}" },
      { label: "Quote link", example: "https://billing.example.com/i/sample-quote", value: "{{link}}" },
    ],
  },
];

/** Only prefill mappings for an approved, unmodified version of a preset. */
export function presetAutomationValues(
  template: { name: string; language: string; body: string; vars: number; status: string },
  scope: WaPresetScope,
) {
  if (template.language !== "en" || template.status !== "APPROVED") return null;
  const preset = WA_TEMPLATE_PRESETS.find(item => item.scope === scope && item.name === template.name
    && item.body === template.body.trim() && item.variables.length === template.vars);
  return preset?.variables.map(variable => variable.value) ?? null;
}

/** The automation values for a preset template, in {{1}}, {{2}}… order */
export const presetValues = (name: string) => WA_TEMPLATE_PRESETS.find((p) => p.name === name)?.variables.map((v) => v.value) ?? null;
