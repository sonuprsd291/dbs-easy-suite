/**
 * "Today" for documents: the business's date in India (IST), not the server's UTC date.
 * Between midnight and 5:30 am IST the UTC date is still yesterday, which put yesterday's date on invoices.
 */
const IST_MIN = 330;
export const businessToday = (now = Date.now()) => new Date(now + IST_MIN * 60_000).toISOString().slice(0, 10);
/** yyyy-mm-dd plus n days */
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** In the browser: the date on the viewer's own clock */
export const localToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
