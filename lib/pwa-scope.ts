/**
 * Which pages an installed app owns (its manifest's "scope"). Chrome and Edge offer to install an app only when no
 * installed app already owns the page, so if each one owned the whole site, installing one would block all the others.
 */
const chromium = (ua: string) => /Chrom(e|ium)\//.test(ua);
const phone = (ua: string) => /Android|Mobile/i.test(ua);

/**
 * One app owns its own section. Shared pages (contacts, settings, sign-in) still open in its window, under a thin
 * address bar. Safari has no such block and may open pages outside the scope elsewhere, so there an app keeps the whole site.
 */
export const appScope = (app: { prefixes: string[] }, ua: string) => (chromium(ua) ? app.prefixes[0] : "/");

/**
 * The whole suite. On a computer it's just Home, since apps open in their own windows. On a phone, or with a single
 * app switched on, everything happens inside it, so it owns the whole site.
 */
export const suiteScope = (ua: string, apps: number) =>
  chromium(ua) && !phone(ua) && apps > 1
    ? { start_url: "/apps?pwa=home", scope: "/apps", launch_handler: { client_mode: "focus-existing" } }
    : { start_url: "/", scope: "/" };
