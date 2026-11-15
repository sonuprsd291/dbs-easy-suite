/** GST API providers (client-safe list). */
export type GstProvider = "gstincheck" | "appyflow" | "custom";
export const GST_PROVIDERS: { id: GstProvider; label: string; site: string; hint: string }[] = [
  { id: "gstincheck", label: "GSTINCheck (gstincheck.co.in)", site: "https://gstincheck.co.in", hint: "Sign up, then copy the API key from your dashboard. Has a free allowance." },
  { id: "appyflow", label: "Appyflow (appyflow.in)", site: "https://appyflow.in", hint: "Sign up for the GST verification API and copy your key secret." },
  { id: "custom", label: "Other provider (custom URL)", site: "", hint: "Any API that returns the GST portal's taxpayer details as JSON. Use {gstin} and {key} in the URL." },
];
