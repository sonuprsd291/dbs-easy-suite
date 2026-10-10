/**
 * White-label brand configuration.
 * All values are driven by environment variables so any reseller can
 * customise without touching code.
 */

export const brand = {
  /** Display name shown in the sidebar, browser tab, and form header */
  name: process.env.NEXT_PUBLIC_BRAND_NAME || "SMB CRM",

  /** Primary accent color (hex) used for buttons and highlights */
  color: process.env.NEXT_PUBLIC_BRAND_COLOR || "#6366f1",

  /** Optional logo URL — falls back to text initials when absent */
  logoUrl: process.env.NEXT_PUBLIC_BRAND_LOGO_URL || null,

  /** Support email shown on the form page */
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || null,
} as const;
