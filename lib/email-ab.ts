/** Subject tests: how many people see each subject. Browser-safe. */
const MIN_SIDE = 10;
/** People per subject. Too few to test on a part? Then everyone is in the test, half and half, and there's no "rest" to send the winner to. */
export function abSize(people: number, percent: number): number {
  const side = Math.max(MIN_SIDE, Math.round((people * percent) / 200));
  return side * 2 >= people ? Math.ceil(people / 2) : side;
}
/** A gap this small can be luck: two proportions, about 95% sure */
export function clearWinner(a: number, aOf: number, b: number, bOf: number): boolean {
  if (!aOf || !bOf) return false;
  const p = (a + b) / (aOf + bOf), se = Math.sqrt(p * (1 - p) * (1 / aOf + 1 / bOf));
  return se > 0 && Math.abs(a / aOf - b / bOf) / se >= 1.96;
}
