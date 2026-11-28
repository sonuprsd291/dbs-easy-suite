/**
 * Repair Service pack: definitions shared by the server and the browser (no database, no Node APIs).
 * A repair job is one device brought in by a customer (a CRM lead): its details, the work, the parts and the status.
 */
export const JOB_STATUSES = [
  { id: "visit", label: "Technician assigned", color: "#0891b2", hint: "Visit or pickup booked" },
  { id: "picked", label: "Picked up", color: "#0d9488", hint: "On its way to the workshop" },
  { id: "received", label: "Received", color: "#6366f1", hint: "Device is with us" },
  { id: "diagnosing", label: "Diagnosing", color: "#0ea5e9", hint: "Finding the fault" },
  { id: "approval", label: "Waiting for approval", color: "#f59e0b", hint: "Estimate sent to the customer" },
  { id: "parts", label: "Waiting for parts", color: "#f97316", hint: "Parts ordered" },
  { id: "repair", label: "In repair", color: "#8b5cf6", hint: "Technician working on it" },
  { id: "ready", label: "Ready for pickup", color: "#10b981", hint: "Customer can collect" },
  { id: "out", label: "Out for delivery", color: "#22c55e", hint: "On its way back to the customer" },
  { id: "delivered", label: "Delivered", color: "#64748b", hint: "Handed back" },
  { id: "cancelled", label: "Returned unrepaired", color: "#ef4444", hint: "Not repaired" },
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number]["id"];
export const OPEN_STATUSES: JobStatus[] = ["visit", "picked", "received", "diagnosing", "approval", "parts", "repair", "ready", "out"];

/** The steps a job goes through, by how the device reaches us: a store visit skips the visit, pickup and delivery steps. */
export function flowFor(serviceType: string | null | undefined): JobStatus[] {
  const work: JobStatus[] = ["received", "diagnosing", "approval", "parts", "repair", "ready"];
  if (serviceType === "pickup") return ["visit", "picked", ...work, "out", "delivered"];
  if (serviceType === "onsite") return ["visit", ...work, "delivered"];
  return [...work, "delivered"];
}
/** Where a new job starts */
export const firstStatus = (serviceType: string | null | undefined): JobStatus => (serviceType === "pickup" || serviceType === "onsite" ? "visit" : "received");

/** Values a WhatsApp template can carry, picked per {{n}} in Settings */
export const MESSAGE_VALUES = [
  { id: "name", label: "Customer's first name" }, { id: "code", label: "Job number" }, { id: "device", label: "Device" },
  { id: "link", label: "Link (receipt, or invoice when ready)" }, { id: "tech", label: "Technician's name" }, { id: "techPhone", label: "Technician's phone" },
  { id: "visit", label: "Visit / pickup time" }, { id: "charge", label: "Diagnostic charges" }, { id: "total", label: "Invoice total" },
  { id: "branch", label: "Branch" }, { id: "review", label: "Google review link" },
] as const;
export const DEFAULT_VALUES = ["name", "code", "device", "link"];
export const statusOf = (id: string) => JOB_STATUSES.find((s) => s.id === id) ?? JOB_STATUSES[0];
export const isStatus = (v: unknown): v is JobStatus => typeof v === "string" && JOB_STATUSES.some((s) => s.id === v);

/** Defaults only: each business sets its own lists in CRM settings → Repair jobs */
export const DEVICE_TYPES = ["Laptop", "Desktop", "MacBook", "Printer", "Monitor", "Tablet", "Phone", "Other"] as const;
export const DEFAULT_BRANDS = ["Dell", "HP", "Lenovo", "Apple", "Asus", "Acer", "MSI", "Samsung", "Canon", "Epson", "Brother"];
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
/** Repair warranty given on delivery, in days (0 = none) */
export const WARRANTY_DAYS = [{ d: 0, label: "No warranty" }, { d: 7, label: "7 days" }, { d: 15, label: "15 days" }, { d: 30, label: "1 month" }, { d: 90, label: "3 months" }, { d: 180, label: "6 months" }, { d: 365, label: "1 year" }] as const;
export const warrantyLabel = (d: number) => WARRANTY_DAYS.find((w) => w.d === d)?.label ?? `${d} days`;

export type JobPart = { id: string; kind: "part" | "service"; name: string; qty: number; rate: number };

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
