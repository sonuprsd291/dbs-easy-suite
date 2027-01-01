// The suite's design language, shared by suite-logo.mjs and pwa-icons.mjs:
// - four flat colours, no gradients or shadows, always on a white tile
// - every symbol is two to four rounded shapes on a 48 grid, about 36 tall
// - each app has one leading colour and a shape of its own, so icons stay easy to tell apart when small
// Blue and amber are the DBS brand colours (same as Marketing Hub); coral and aqua complement them.
export const BLUE = "#1746FF", AMBER = "#FFB800", CORAL = "#FF5A4F", AQUA = "#00BFCB", WHITE = "#ffffff";
const B = BLUE, C = CORAL, G = AMBER, T = AQUA, W = WHITE;

const f = (c, d) => `<path fill="${c}" d="${d}"/>`;
const circ = (c, x, y, r) => `<circle fill="${c}" cx="${x}" cy="${y}" r="${r}"/>`;
const rr = (c, x, y, w, h, r) => `<rect fill="${c}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;

export const GLYPHS = {
  // CRM: the sales funnel, many leads down to one customer
  crm: f(B, "M9 6H39A5 5 0 0 1 39 16H9A5 5 0 0 1 9 6Z") + f(C, "M14 19H34A5 5 0 0 1 34 29H14A5 5 0 0 1 14 19Z") + circ(G, 24, 37, 5),
  // Invoice: a bill with a folded corner and ₹
  invoice: f(T, "M13 5H28L39 16V38A5 5 0 0 1 34 43H14A5 5 0 0 1 9 38V9A4 4 0 0 1 13 5Z") + f(G, "M28 5L39 16H31A3 3 0 0 1 28 13Z")
    + `<path d="M17 20H30M17 26H30M20 20C28 20 28 31.5 19 31.5L27 38" fill="none" stroke="${W}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  // Projects: a board with columns of cards
  projects: rr(B, 5, 6, 11, 36, 5) + rr(G, 18.5, 6, 11, 24, 5) + rr(C, 32, 6, 11, 15, 5) + rr(T, 32, 24, 11, 11, 5),
  // Accounts: a chart with one share taken out
  accounts: f(B, "M22 9A17 17 0 1 0 39 26H27A5 5 0 0 1 22 21Z") + f(G, "M27 5A16 16 0 0 1 43 21H30A3 3 0 0 1 27 18Z"),
  // Inventory: a box
  inventory: f(G, "M24 4L41 13.5L24 23L7 13.5Z") + f(C, "M5.5 17L22.5 26.5V44L8 36A5 5 0 0 1 5.5 31.6Z") + f(B, "M42.5 17L25.5 26.5V44L40 36A5 5 0 0 0 42.5 31.6Z"),
  // HR: a person, shoulders drawn as the logo's nested arches
  hr: circ(G, 24, 13.5, 8.5) + f(C, "M9 42A3 3 0 0 1 6 39A18 14 0 0 1 42 39A3 3 0 0 1 39 42Z") + f(B, "M15 42V41A9 8.5 0 0 1 33 41V42Z"),
  // Email: a sealed envelope
  email: rr(B, 4, 9, 40, 31, 6) + f(C, "M10 9H38A6 6 0 0 1 44 15L27 27.5A5 5 0 0 1 21 27.5L4 15A6 6 0 0 1 10 9Z") + circ(G, 24, 18.5, 4.5),
  // Calendar: a page with rings and today marked
  calendar: rr(C, 6, 8, 36, 35, 6) + f(B, "M12 8H36A6 6 0 0 1 42 14V19H6V14A6 6 0 0 1 12 8Z") + rr(G, 13, 4, 5, 9, 2.5) + rr(G, 30, 4, 5, 9, 2.5)
    + rr(W, 13, 24, 8, 6, 2) + rr(W, 13, 33, 8, 5, 2) + rr(G, 26, 24.5, 9.5, 9.5, 3),
  // WhatsApp marketing: one message, and the next one going out behind it
  whatsapp: f(B, "M29 15H38A6 6 0 0 1 44 21V34A6 6 0 0 1 41 39V45L34 40H22A6 6 0 0 1 16 34Z")
    + f(T, "M20 5A15 15 0 0 1 20 35A15 15 0 0 1 13 33.3L5 35.5L7 28A15 15 0 0 1 20 5Z") + circ(W, 13.5, 20, 2.3) + circ(W, 20, 20, 2.3) + circ(W, 26.5, 20, 2.3),
  // Team chat (no app of its own, shown next to the apps)
  chat: f(C, "M12 6H36A7 7 0 0 1 43 13V28A7 7 0 0 1 36 35H24L14 43V35H12A7 7 0 0 1 5 28V13A7 7 0 0 1 12 6Z") + rr(W, 13, 14, 22, 4.5, 2.25) + rr(G, 13, 22.5, 14, 4.5, 2.25),
};

/** One-colour version for Android's status bar: each layer is cut out from the one below it, so the shapes still read. */
export const silhouette = (glyph) => glyph
  .replaceAll(`stroke="${W}"`, `stroke="#000"`).replaceAll(`fill="${W}"`, `fill="#000"`)
  .replace(new RegExp(`fill="(?:${[B, C, G, T].join("|")})"`, "g"), `fill="#fff" stroke="#000" stroke-width="2.6"`);
