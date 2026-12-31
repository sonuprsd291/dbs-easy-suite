/** What a segment can filter on, shared by the server and the browser. No imports: keep it that way. */
export type FieldKind = "list" | "days" | "money" | "yesno";
export type Op = "in" | "not_in" | "within" | "not_within" | "gte" | "lte" | "yes" | "no";
/** Where the options for a "list" field come from */
export type OptionSource = "stages" | "stageTypes" | "sources" | "owners" | "tags" | "labels";
export type FieldDef = {
  id: string; label: string; group: string; kind: FieldKind; options?: OptionSource;
  /** The app the information comes from; the field is offered only when that app is on */
  needs?: "crm" | "invoice" | "email" | "whatsapp";
  /** Describes one enquiry, so all such rules must fit the same lead */
  lead?: boolean;
  ops: { id: Op; label: string }[];
};

const LIST: FieldDef["ops"] = [{ id: "in", label: "is any of" }, { id: "not_in", label: "is none of" }];
const AGE: FieldDef["ops"] = [{ id: "within", label: "in the last" }, { id: "not_within", label: "more than … ago" }];
const RECENT: FieldDef["ops"] = [{ id: "within", label: "in the last" }, { id: "not_within", label: "not in the last" }];
const MONEY: FieldDef["ops"] = [{ id: "gte", label: "is at least" }, { id: "lte", label: "is at most" }];

export const FIELDS: FieldDef[] = [
  { id: "stage", label: "Pipeline stage", group: "CRM leads", kind: "list", options: "stages", needs: "crm", lead: true, ops: LIST },
  { id: "stage_type", label: "Lead status", group: "CRM leads", kind: "list", options: "stageTypes", needs: "crm", lead: true, ops: LIST },
  { id: "source", label: "Lead source", group: "CRM leads", kind: "list", options: "sources", needs: "crm", lead: true, ops: LIST },
  { id: "tag", label: "Lead tag", group: "CRM leads", kind: "list", options: "tags", needs: "crm", lead: true, ops: LIST },
  { id: "owner", label: "Lead owner", group: "CRM leads", kind: "list", options: "owners", needs: "crm", lead: true, ops: LIST },
  { id: "lead_created", label: "Enquired", group: "CRM leads", kind: "days", needs: "crm", lead: true, ops: AGE },
  { id: "lead_value", label: "Lead value", group: "CRM leads", kind: "money", needs: "crm", lead: true, ops: MONEY },
  { id: "chatted", label: "Messaged you on WhatsApp", group: "CRM leads", kind: "days", needs: "crm", ops: RECENT },
  { id: "label", label: "Contact label", group: "Contacts", kind: "list", options: "labels", ops: LIST },
  { id: "contact_created", label: "Added to contacts", group: "Contacts", kind: "days", ops: AGE },
  { id: "bought", label: "Has paid you", group: "Purchases", kind: "yesno", needs: "invoice", ops: [{ id: "yes", label: "yes" }, { id: "no", label: "never" }] },
  { id: "paid_total", label: "Total paid", group: "Purchases", kind: "money", needs: "invoice", ops: MONEY },
  { id: "last_paid", label: "Last paid", group: "Purchases", kind: "days", needs: "invoice", ops: AGE },
  { id: "email_opened", label: "Opened your email", group: "Email activity", kind: "days", needs: "email", ops: RECENT },
  { id: "email_clicked", label: "Clicked your email", group: "Email activity", kind: "days", needs: "email", ops: RECENT },
  { id: "wa_read", label: "Read your broadcast", group: "WhatsApp activity", kind: "days", needs: "whatsapp", ops: RECENT },
  { id: "wa_replied", label: "Replied to your broadcast", group: "WhatsApp activity", kind: "days", needs: "whatsapp", ops: RECENT },
  { id: "wa_consent", label: "Opted in to WhatsApp offers", group: "WhatsApp activity", kind: "yesno", needs: "whatsapp", ops: [{ id: "yes", label: "yes" }, { id: "no", label: "no" }] },
];
export const fieldDef = (id: string) => FIELDS.find((f) => f.id === id);
export const STAGE_TYPES = [{ id: "open", name: "Open" }, { id: "qualified", name: "Qualified" }, { id: "won", name: "Won" }, { id: "lost", name: "Lost" }];

export type Rule = { field: string; op: Op; value?: string[] | number };
export type SegmentRules = { match: "all" | "any"; rules: Rule[] };
