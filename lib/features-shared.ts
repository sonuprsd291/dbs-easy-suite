/** Optional features (no database: shared by the server and the browser). See lib/features.ts. */
export const FEATURES = [
  { id: "branches", label: "Branches", blurb: "Outlets with the PIN codes they cover and their own team. Leads are routed to a branch, Branch managers see their branch's leads, and each branch's details print on its receipts and invoices." },
  { id: "waFlow", label: "WhatsApp question flow", blurb: "New WhatsApp chats answer a few questions (PIN code, what they need…) before your team takes over, with reminders when they go quiet." },
  { id: "oneOpenLead", label: "One open lead per phone number", blurb: "A new enquiry from someone who already has an open lead is added to that lead instead of making a second one." },
  { id: "quickInvoice", label: "Quote and invoice from the lead, in a popup", blurb: "The lead page's Quote and Invoice buttons make the draft right there and preview it, instead of opening the invoice editor." },
  { id: "manufacturing", label: "Manufacturing (Inventory)", blurb: "Bills of materials and work orders: making an item uses up its components and adds the finished goods at cost. Needs DBS Easy Inventory." },
  { id: "multiOwner", label: "More than one owner per lead", blurb: "A lead can have extra owners besides the main one. They see the lead and its chat, get a notification when added, and it counts as theirs under \"My leads\". Reports still credit the main owner." },
  { id: "socialInbox", label: "Instagram & Facebook inbox", blurb: "Instagram DMs, Messenger chats and comments on your posts come into a Social inbox in the CRM, separate from WhatsApp. Reply from one place, reply to comments publicly or by DM, hide spam, and turn people into leads. Connect your Page in Core settings → Instagram & Facebook." },
  { id: "aiAccess", label: "AI assistants (MCP)", blurb: "Let people connect Claude or another AI assistant to this workspace. It works as that person, with exactly their access, from My account → AI assistants." },
  { id: "activityDetail", label: "Detailed activity log", blurb: "Every change to a lead's details and every invoice action (made, edited, sent, payment, deleted) goes on the lead's activity, with who did it." },
] as const;
export type FeatureId = (typeof FEATURES)[number]["id"];

/** Features an industry pack switches on by default while it's enabled */
export const PACK_FEATURES: Record<string, FeatureId[]> = { repair: ["branches", "quickInvoice", "activityDetail"] };
