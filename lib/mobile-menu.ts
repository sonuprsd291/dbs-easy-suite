/**
 * Phone menu arrangement (Settings → Mobile menu), per app: which items sit in the bottom bar and in what order,
 * which go under More, and which are hidden on phones. Setting "menu.mobile" = { [app]: MobileMenu }.
 * No arrangement saved for an app = the built-in layout. Admin pages always stay reachable under More.
 */
export type MobileMenu = { bar: string[]; more: string[]; hidden: string[] };
export type MobileMenus = Partial<Record<string, MobileMenu>>;
/** The phone bar holds three pages, plus the + (create) and Apps buttons */
export const MAX_BAR = 3;

export function parseMobileMenus(raw: string | null | undefined): MobileMenus {
  try {
    const v = JSON.parse(raw || "{}");
    if (!v || typeof v !== "object") return {};
    const list = (x: unknown) => (Array.isArray(x) ? x.filter((h): h is string => typeof h === "string" && h.startsWith("/")).slice(0, 60) : []);
    const out: MobileMenus = {};
    for (const [app, m] of Object.entries(v as Record<string, Partial<MobileMenu>>)) {
      if (!/^[a-z]{2,20}$/.test(app) || !m) continue;
      out[app] = { bar: list(m.bar).slice(0, MAX_BAR), more: list(m.more), hidden: list(m.hidden) };
    }
    return out;
  } catch { return {}; }
}

/**
 * Split an app's menu (already limited to what this person may open) into the bottom bar and the More list.
 * `defaults` is the built-in split, used when nothing is saved or for items added since (e.g. a new pack page).
 */
export function arrange<T extends { href: string; admin?: boolean }>(items: T[], m: MobileMenu | undefined, isDefaultBar: (t: T) => boolean): { bar: T[]; more: T[] } {
  if (!m) return { bar: items.filter(isDefaultBar), more: items.filter((t) => !isDefaultBar(t)) };
  const by = new Map(items.map((t) => [t.href, t]));
  const known = new Set([...m.bar, ...m.more, ...m.hidden]);
  const bar = m.bar.map((h) => by.get(h)).filter((t): t is T => !!t);
  // Anything not placed yet (a page added since) goes where it would by default
  const extraBar = items.filter((t) => !known.has(t.href) && isDefaultBar(t));
  const fullBar = [...bar, ...extraBar].slice(0, MAX_BAR);
  const inBar = new Set(fullBar.map((t) => t.href));
  const ordered = [...m.more.map((h) => by.get(h)).filter((t): t is T => !!t), ...items.filter((t) => !known.has(t.href))];
  // Hidden items vanish on phones, except admin pages (never lock an admin out of settings)
  const more = [...ordered, ...items.filter((t) => m.hidden.includes(t.href) && t.admin), ...items.filter((t) => m.bar.includes(t.href) && !inBar.has(t.href))]
    .filter((t, i, a) => !inBar.has(t.href) && a.findIndex((x) => x.href === t.href) === i);
  return { bar: fullBar, more };
}
