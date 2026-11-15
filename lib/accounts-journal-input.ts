/** Input checks for a journal typed by hand. */
import { accounts, checkLines, isDate, type LineIn } from "@/lib/accounts-db";

export function cleanJournal(b: Record<string, unknown>): { error: string } | { date: string; narration: string | null; lines: LineIn[] } {
  if (!isDate(b.date)) return { error: "Enter the date" };
  const narration = typeof b.narration === "string" ? b.narration.trim().slice(0, 500) || null : null;
  const raw = Array.isArray(b.lines) ? (b.lines as Record<string, unknown>[]).slice(0, 100) : [];
  const lines: LineIn[] = [];
  for (const l of raw) {
    const debit = Math.round(Number(l?.debit) || 0), credit = Math.round(Number(l?.credit) || 0);
    if (!debit && !credit) continue;
    const a = accounts.get(String(l?.accountId ?? ""));
    if (!a) return { error: "Choose an account on every line" };
    if (a.archived) return { error: `“${a.name}” is archived` };
    const partyName = typeof l?.partyName === "string" ? l.partyName.trim().slice(0, 160) || null : null;
    lines.push({ accountId: a.id, debit, credit, memo: typeof l?.memo === "string" ? l.memo.trim().slice(0, 200) || null : null,
      ...(partyName && (a.sysKey === "ar" || a.sysKey === "ap") ? { partyType: a.sysKey === "ar" ? "customer" : "vendor", partyName } : {}) });
  }
  const err = checkLines(lines);
  if (err) return { error: err };
  return { date: b.date as string, narration, lines };
}
