/**
 * Activating a licence key: the one place that saves a key and decides which apps it switches on.
 * Used by Settings → Licence, the first-run setup screen and `LICENCE_KEY` in .env.
 *
 * A new install starts with the key's main app (the first app in it) switched on; the other apps the client
 * bought are offered with Install. An install that already has apps keeps the ones the key still covers.
 * Apps outside the key never switch on.
 */
import db from "@/lib/db";
import { LICENCE_KEY, licenceState, readLicence, refreshLicenceStatus, type LicenceState } from "@/lib/licence";
import { isPack, parentModule, parseEnabled, type ModuleId } from "@/lib/modules";

export type ActivateResult = { ok: true; state: LicenceState; client: string; apps: string[] } | { ok: false; error: string; status: number };

/** Which apps to switch on for a key: kept apps it still covers, plus its main app when no app would be on. */
export function appsForKey(saved: string | null, hadKey: boolean, keyApps: readonly ModuleId[], allowed: readonly ModuleId[]): ModuleId[] {
  const fresh = !saved && !hadKey;
  const current = fresh ? [] : parseEnabled(saved);
  const on = new Set(current.filter((a) => a !== "core" && allowed.includes(a)));
  if (![...on].some((a) => !isPack(a))) {
    const main = keyApps.find((a) => allowed.includes(a) && !isPack(a)) ?? keyApps.map(parentModule).find((a) => allowed.includes(a as ModuleId));
    if (main) on.add(main as ModuleId);
  }
  return [...on];
}

/**
 * Check a key and save it with its apps. `waitForCheck` (Settings, setup screen) refuses a key that couldn't be
 * checked with the issuer yet; without it (.env on start) the key is saved anyway and its apps unlock as soon as
 * the background check succeeds.
 */
export async function activateLicence(raw: string, opts: { waitForCheck: boolean }): Promise<ActivateResult> {
  const key = raw.trim().replace(/\s+/g, "");
  const r = readLicence(key);
  if (!r.ok) return { ok: false, error: r.error, status: 400 };
  await refreshLicenceStatus(key).catch(() => false);
  const st = licenceState(Date.now(), key);
  if (st.status === "unverified" && opts.waitForCheck) return { ok: false, error: st.message, status: 503 };
  if (st.status === "invalid" || st.status === "expired" || st.status === "revoked") return { ok: false, error: st.message, status: 400 };

  // Until the first check succeeds nothing is allowed yet: plan from the key's own apps so its main app is ready
  const allowed = st.status === "unverified" ? r.licence.apps : st.allowed;
  const on = appsForKey(db.settings.get("modules.enabled"), !!db.settings.get(LICENCE_KEY), r.licence.apps, allowed);
  // Save the key and the apps together so the old licence survives a failed activation
  db.settings.setMany({ [LICENCE_KEY]: key, "modules.enabled": JSON.stringify(on) });
  return { ok: true, state: licenceState(), client: r.licence.client, apps: r.licence.apps };
}

/** On start: a key in .env (`LICENCE_KEY`) is activated once, when this install has no key yet. */
export async function activateEnvLicence(): Promise<void> {
  const key = (process.env.LICENCE_KEY ?? "").trim();
  if (!key || db.settings.get(LICENCE_KEY)) return;
  const r = await activateLicence(key, { waitForCheck: false });
  if (r.ok) console.log(`[licence] Key from .env activated for ${r.client}: ${r.apps.join(", ")}`);
  else console.warn("[licence] LICENCE_KEY in .env was refused:", r.error);
}
