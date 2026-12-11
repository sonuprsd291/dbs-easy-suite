/**
 * Repair Service pack: definitions shared by the server and the browser (no database, no Node APIs).
 * A repair job is one device brought in by a customer (a CRM lead): its details, the work, the parts and the status.
 */
/**
 * Statuses. Each has a fixed kind (what it means to the app: messages, timestamps, the customer page, the lead's stage)
 * and a label, colour and on/off each business chooses (Settings → Repair jobs → Statuses). A business can add its
 * own steps too (kind "working"). The defaults are short, like a typical service-centre ERP:
 * Received → Repair in progress → Ready → Payment received → Delivered, with the visit / pickup steps only for those bookings.
 */
export type StatusKind = "booked" | "picked" | "received" | "working" | "ready" | "paid" | "out" | "delivered" | "cancelled";
export type StatusDef = {
  id: string; label: string; color: string; hint: string; kind: StatusKind;
  /** Hidden statuses aren't offered (jobs already in one keep it) */
  on: boolean;
  /** Lead stage this status moves the lead to (the lead follows its least advanced open job) */
  stage?: string | null;
};
export const JOB_STATUSES: StatusDef[] = [
  { id: "visit", label: "Visit / pickup booked", color: "#0891b2", hint: "Technician assigned for the visit or pickup", kind: "booked", on: true },
  { id: "picked", label: "Picked up", color: "#0d9488", hint: "On its way to the workshop", kind: "picked", on: true },
  { id: "received", label: "Device received", color: "#6366f1", hint: "Device is with us", kind: "received", on: true },
  { id: "diagnosing", label: "Diagnosing", color: "#0ea5e9", hint: "Finding the fault", kind: "working", on: false },
  { id: "approval", label: "Waiting for approval", color: "#f59e0b", hint: "Estimate sent to the customer", kind: "working", on: false },
  { id: "parts", label: "Waiting for parts", color: "#f97316", hint: "Parts ordered", kind: "working", on: false },
  { id: "repair", label: "Repair in progress", color: "#8b5cf6", hint: "Technician working on it", kind: "working", on: true },
  { id: "ready", label: "Ready", color: "#10b981", hint: "Repaired: send the invoice", kind: "ready", on: true },
  { id: "paid", label: "Payment received", color: "#2563eb", hint: "Invoice paid", kind: "paid", on: true },
  { id: "out", label: "Out for delivery", color: "#22c55e", hint: "On its way back to the customer", kind: "out", on: true },
  { id: "delivered", label: "Delivered", color: "#64748b", hint: "Handed back", kind: "delivered", on: true },
  { id: "cancelled", label: "Returned unrepaired", color: "#ef4444", hint: "Not repaired", kind: "cancelled", on: true },
];
export type JobStatus = string;
/** Statuses that must stay on: every job needs a start, an end and a way out */
export const REQUIRED_STATUSES = ["received", "delivered", "cancelled"];
const CLOSED: StatusKind[] = ["delivered", "cancelled"];

/**
 * A business's saved list, made whole: every built-in status is there (in its saved place, or its default one),
 * custom ones keep their place, and the required ones stay on.
 */
export function resolveStatuses(saved: unknown): StatusDef[] {
  const list = Array.isArray(saved) ? saved as Partial<StatusDef>[] : [];
  const out: StatusDef[] = [];
  const seen = new Set<string>();
  for (const x of list) {
    if (!x || typeof x.id !== "string" || seen.has(x.id)) continue;
    const base = JOB_STATUSES.find((b) => b.id === x.id);
    if (!base && !/^c_[a-z0-9]{4,16}$/.test(x.id)) continue;
    const label = typeof x.label === "string" && x.label.trim() ? x.label.trim().slice(0, 40) : base?.label ?? "Step";
    out.push({
      id: x.id, label, kind: base?.kind ?? "working",
      color: typeof x.color === "string" && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : base?.color ?? "#8b5cf6",
      hint: typeof x.hint === "string" ? x.hint.slice(0, 80) : base?.hint ?? "",
      on: REQUIRED_STATUSES.includes(x.id) ? true : x.on !== false,
      stage: typeof x.stage === "string" && x.stage ? x.stage : null,
    });
    seen.add(x.id);
  }
  // Built-ins missing from the saved list go back in at their default place
  JOB_STATUSES.forEach((b, i) => {
    if (seen.has(b.id)) return;
    const after = JOB_STATUSES.slice(0, i).reverse().find((p) => seen.has(p.id));
    const at = after ? out.findIndex((o) => o.id === after.id) + 1 : 0;
    out.splice(at, 0, { ...b, stage: null });
    seen.add(b.id);
  });
  // The end statuses always come last
  return [...out.filter((x) => !CLOSED.includes(x.kind)), ...out.filter((x) => x.kind === "delivered"), ...out.filter((x) => x.kind === "cancelled")];
}

export const DEFAULT_STATUSES = resolveStatuses([]);
export const statusOf = (id: string, list: StatusDef[] = DEFAULT_STATUSES): StatusDef =>
  list.find((s) => s.id === id) ?? JOB_STATUSES.find((s) => s.id === id) ?? { id, label: id, color: "#64748b", hint: "", kind: "working", on: true };
export const isStatus = (v: unknown, list: StatusDef[] = DEFAULT_STATUSES): v is string => typeof v === "string" && list.some((s) => s.id === v);
export const kindOf = (id: string, list: StatusDef[] = DEFAULT_STATUSES) => statusOf(id, list).kind;
/** Every status a job can still be worked on in (hidden ones too: jobs may already be in them) */
export const openStatuses = (list: StatusDef[] = DEFAULT_STATUSES) => list.filter((s) => !CLOSED.includes(s.kind)).map((s) => s.id);
export const OPEN_STATUSES = openStatuses();
export const isOpen = (id: string, list: StatusDef[] = DEFAULT_STATUSES) => !CLOSED.includes(kindOf(id, list));

/** The steps a job goes through, by how the item reaches us: visit only for pickup and onsite, picked up and out for delivery only for pickup. */
export function flowFor(serviceType: string | null | undefined, list: StatusDef[] = DEFAULT_STATUSES, current?: string): string[] {
  return list.filter((s) => {
    if (s.kind === "cancelled") return false;
    if (!s.on && s.id !== current) return false;
    if (s.kind === "booked") return serviceType === "pickup" || serviceType === "onsite";
    if (s.kind === "picked" || s.kind === "out") return serviceType === "pickup";
    return true;
  }).map((s) => s.id);
}

/** Where a new job starts */
export const firstStatus = (serviceType: string | null | undefined, list: StatusDef[] = DEFAULT_STATUSES): string => flowFor(serviceType, list)[0] ?? "received";

/** Values a WhatsApp template can carry, picked per {{n}} in Settings */
export const MESSAGE_VALUES = [
  { id: "name", label: "Customer's first name" }, { id: "code", label: "Job number" }, { id: "device", label: "Device" },
  { id: "link", label: "Link (receipt, or invoice when ready)" }, { id: "tech", label: "Technician's name" }, { id: "techPhone", label: "Technician's phone" },
  { id: "visit", label: "Visit / pickup time" }, { id: "charge", label: "Diagnostic charges" }, { id: "total", label: "Invoice total" },
  { id: "branch", label: "Branch" }, { id: "review", label: "Google review link" },
] as const;
export const DEFAULT_VALUES = ["name", "code", "device", "link"];
/** Values a PDF template's {{n}} can carry */
export const DOC_VALUES = [
  { id: "name", label: "Customer's first name" }, { id: "ref", label: "Job or invoice number" }, { id: "amount", label: "Amount" },
  { id: "code", label: "Job number" }, { id: "device", label: "Device" }, { id: "branch", label: "Branch" },
] as const;
export const DEFAULT_DOC_VALUES = ["ref", "name", "amount"];
/** The message that goes with the PDF when there's no template (inside the 24-hour window). {{name}} {{ref}} {{amount}} {{business}} */
export const DOC_TEXT: Record<"receipt" | "invoice" | "paid", string> = {
  receipt: "Hi {{name}}, here is your device receipt ({{ref}}) from {{business}}. Please keep it for collection.",
  invoice: "Hi {{name}}, your repair is complete. Here is your invoice {{ref}} for {{amount}}.",
  paid: "Hi {{name}}, thank you for your payment. Here is your paid invoice {{ref}} for {{amount}}.",
};


/** Defaults only: each business sets its own lists in Settings → Repair jobs */
export const DEVICE_TYPES = ["Laptop", "Desktop", "MacBook", "Printer", "Monitor", "Tablet", "Phone", "Other"] as const;
export const DEFAULT_BRANDS = ["Dell", "HP", "Lenovo", "Apple", "Asus", "Acer", "MSI", "Microsoft", "Samsung", "Canon", "Epson", "Brother"];
/** "Laptop, Desktop\nPrinter" → ["Laptop", "Desktop", "Printer"] */
export const listOf = (v: unknown, max = 80): string[] =>
  [...new Set((Array.isArray(v) ? v.join("\n") : typeof v === "string" ? v : "").split(/[\n,]+/).map((x) => x.trim().slice(0, 40)).filter(Boolean))].slice(0, max);
export const WARRANTY = [
  { id: "none", label: "No warranty" },
  { id: "manufacturer", label: "Under manufacturer warranty" },
  { id: "ours", label: "Under our repair warranty" },
] as const;

/** How the device reaches us */
export const SERVICE_TYPES = [{ id: "store", label: "Store visit" }, { id: "pickup", label: "Pickup" }, { id: "onsite", label: "Onsite" }] as const;
export const TIME_SLOTS = ["09:00–12:00", "12:00–15:00", "15:00–18:00", "18:00–21:00"] as const;
export const POWER = [{ id: "", label: "Not checked" }, { id: "on", label: "Powers on" }, { id: "none", label: "No power" }, { id: "intermittent", label: "Intermittent" }] as const;
export const PAYMENT_MODES = ["Cash", "UPI", "Card", "Bank transfer", "Other"] as const;
/** On the job: one way, or "Split" (part cash, part UPI/card…) */
export const JOB_PAYMENT_MODES = [...PAYMENT_MODES, "Split"] as const;
/** Repair warranty given on delivery, in days (0 = none) */
export const WARRANTY_DAYS = [{ d: 0, label: "No warranty" }, { d: 7, label: "7 days" }, { d: 15, label: "15 days" }, { d: 30, label: "1 month" }, { d: 90, label: "3 months" }, { d: 180, label: "6 months" }, { d: 365, label: "1 year" }, { d: 730, label: "2 years" }, { d: 1095, label: "3 years" }] as const;
export const warrantyLabel = (d: number) => WARRANTY_DAYS.find((w) => w.d === d)?.label
  ?? (d % 365 === 0 ? `${d / 365} years` : d % 30 === 0 ? `${d / 30} months` : `${d} days`);

export type JobPart = { id: string; kind: "part" | "service"; name: string; qty: number; rate: number; /** warranty on this line, days (0 = none) */ warrantyDays?: number };
/** "Display (Warranty: 3 months)" for the invoice and job sheet */
export const partLabel = (p: Pick<JobPart, "name" | "warrantyDays">) => (p.warrantyDays ? `${p.name} (Warranty: ${warrantyLabel(p.warrantyDays)})` : p.name);

export type RepairJob = {
  id: string; number: number; code: string; leadId: string;
  deviceType: string; brand: string | null; model: string | null; serial: string | null;
  issue: string; accessories: string | null; condition: string | null; warranty: string;
  status: JobStatus; technicianId: string | null; estimate: number; diagnosis: string | null;
  parts: JobPart[]; promisedAt: string | null; receivedAt: string; readyAt: string | null; deliveredAt: string | null;
  invoiceId: string | null; createdBy: string | null; createdAt: string; updatedAt: string;
  // Booking and intake
  serviceType: string; slotDate: string | null; slot: string | null; urgent: boolean;
  power: string; liquid: boolean; physical: boolean; photoId: string | null;
  // Money and hand-over
  diagCharge: number; onsiteAgreed: boolean; work: string | null; warrantyDays: number;
  paymentMode: string | null; paymentProofId: string | null; publicToken: string;
  errorMsg: string | null;
};

/** A job with what the screens show next to it: the customer and the technician's name. */
export type JobView = RepairJob & {
  customer: { name: string; company: string | null; phone: string | null; email: string | null; city: string | null } | null;
  technicianName: string | null;
  canOpenLead: boolean;
  invoice: { id: string; number: string; status: string; total: number; paid: number; token: string } | null;
  branch: string | null;
};

export const partsTotal = (parts: JobPart[]) => parts.reduce((s, p) => s + (Number(p.qty) || 0) * (Number(p.rate) || 0), 0);
export const deviceName = (j: Pick<RepairJob, "deviceType" | "brand" | "model">) => [j.brand, j.model].filter(Boolean).join(" ") || j.deviceType;
export const jobCode = (prefix: string, n: number) => `${prefix || "JOB"}-${String(n).padStart(4, "0")}`;
