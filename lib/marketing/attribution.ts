/**
 * Which message gets the credit for a lead, a won deal or a sale.
 *
 * The rule, the same for every channel: the person must have done something with the message (sending alone earns
 * nothing), and the last message they acted on before the result gets all of the credit. A click or a reply counts for
 * 30 days; an open for 7, because some email apps open everything by themselves.
 */
const DAY = 86_400_000;
export const ACTED_DAYS = 30, OPENED_DAYS = 7;

/** `keys` identify the person: "e:<email>", "c:<contact id>", "p:<phone>" */
export type Touch = { source: string; keys: string[]; at: number; until: number };
/** `at` is when the lead came in, the deal was won, or the invoice was raised */
export type Outcome = { kind: "lead" | "won" | "sale"; keys: string[]; at: number; value: number };
export type Results = { leads: number; won: number; wonValue: number; sales: number; revenue: number };
export const noResults = (): Results => ({ leads: 0, won: 0, wonValue: 0, sales: 0, revenue: 0 });

export const acted = (source: string, keys: string[], at: number): Touch => ({ source, keys, at, until: at + ACTED_DAYS * DAY });
export const opened = (source: string, keys: string[], at: number): Touch => ({ source, keys, at, until: at + OPENED_DAYS * DAY });

export function credit(touches: Touch[], outcomes: Outcome[]): Map<string, Results> {
  const by = new Map<string, Touch[]>();
  for (const t of touches) for (const k of new Set(t.keys)) { const l = by.get(k); if (l) l.push(t); else by.set(k, [t]); }
  const out = new Map<string, Results>();
  for (const o of outcomes) {
    let best: Touch | null = null;
    for (const k of o.keys) for (const t of by.get(k) ?? []) if (t.at <= o.at && o.at <= t.until && (!best || t.at > best.at)) best = t;
    if (!best) continue;
    let r = out.get(best.source);
    if (!r) out.set(best.source, r = noResults());
    if (o.kind === "lead") r.leads++;
    else if (o.kind === "won") { r.won++; r.wonValue += o.value; }
    else { r.sales++; r.revenue += o.value; }
  }
  return out;
}
