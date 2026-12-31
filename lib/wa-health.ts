/** What Meta says about the WhatsApp account itself: can it send, how people rate it, and which currency it's billed in. */
import { getWAConfig } from "./config";
import { graph } from "./wa-profile";

export type Alert = { id: string; bad: boolean; text: string; href?: string };
export type WaHealth = { alerts: Alert[]; /** null = Meta didn't say */ quality: string | null; currency: string | null; /** Meta couldn't be asked about everything */ partial: boolean };

type Entity = { entity_type?: string; can_send_message?: string; additional_info?: string[]; errors?: { error_description?: string; possible_solution?: string }[] };
export type Raw = { number: { display_phone_number?: string; quality_rating?: string } | null; account: { currency?: string; country?: string; health_status?: { can_send_message?: string; entities?: Entity[] } } | null };

const line = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

export function readHealth({ number, account }: Raw): WaHealth {
  const alerts: Alert[] = [], h = account?.health_status, state = h?.can_send_message;
  if (state === "BLOCKED" || state === "LIMITED") {
    const e = h?.entities?.filter((x) => x.can_send_message === state) ?? [];
    const why = [...new Set(e.flatMap((x) => (state === "BLOCKED" ? (x.errors ?? []).flatMap((r) => [r.error_description, r.possible_solution]) : x.additional_info ?? [])).filter((x): x is string => !!x))].slice(0, 2).map(line).join(" ");
    alerts.push({ id: "health", bad: state === "BLOCKED", text: `${state === "BLOCKED" ? "Meta is blocking messages from this account." : "Meta is limiting messages from this account."}${why ? ` ${why.slice(0, 300)}` : ""}` });
  }
  const currency = account?.currency?.toUpperCase() || null;
  const indian = account?.country ? account.country.toUpperCase() === "IN" : !!number?.display_phone_number?.replace(/\D/g, "").startsWith("91");
  if (currency && currency !== "INR" && indian) alerts.push({ id: "currency", bad: true, text: `This account is billed in ${currency}, not INR. From 1 January 2027 Meta stops delivering for eligible Indian accounts that aren't on INR. Check it in Meta's Billing Hub.` });
  const quality = number?.quality_rating?.toUpperCase() || null;
  if (quality === "RED") alerts.push({ id: "quality", bad: true, text: "Meta rates your number's quality as low, because people are blocking or reporting your messages. Send less often, and only to people who opted in." });
  else if (quality === "YELLOW") alerts.push({ id: "quality", bad: false, text: "Meta rates your number's quality as medium. Send only to people who expect to hear from you." });
  return { alerts, quality, currency, partial: !number || !account };
}

let cache: { key: string; at: number; value: Promise<WaHealth> } | null = null;
/** Asked at most every 10 minutes, or every minute after Meta couldn't be reached. Null = WhatsApp isn't connected. */
export async function waHealth(): Promise<WaHealth | null> {
  const { phoneNumberId, accessToken, wabaId } = getWAConfig();
  if (!phoneNumberId || !accessToken) return null;
  const key = `${phoneNumberId}|${wabaId}|${accessToken}`;
  if (cache?.key === key && Date.now() - cache.at < ((await cache.value).partial ? 60_000 : 600_000)) return cache.value;
  const ask = (path: string) => graph(path, accessToken).catch(() => null);
  const value = Promise.all([ask(`${phoneNumberId}?fields=display_phone_number,quality_rating`), wabaId ? ask(`${wabaId}?fields=currency,country,health_status`) : null])
    .then(([number, account]) => readHealth({ number, account }));
  cache = { key, at: Date.now(), value };
  return value;
}
