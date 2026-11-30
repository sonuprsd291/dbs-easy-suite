/**
 * Extras the base suite has (no database: shared by the server and the browser). See lib/features.ts.
 * Each one is simply part of the app; one that belongs to a pack or app (`needs`) shows only once that is added.
 */
export const FEATURES = [
  { id: "branches", needs: "repair" },
  { id: "waFlow" },
  { id: "oneOpenLead" },
  { id: "quickInvoice" },
  { id: "manufacturing", needs: "inventory" },
  { id: "multiOwner" },
  { id: "socialInbox" },
  { id: "aiAccess" },
  { id: "activityDetail" },
] as const satisfies readonly { id: string; needs?: string }[];
export type FeatureId = (typeof FEATURES)[number]["id"];
