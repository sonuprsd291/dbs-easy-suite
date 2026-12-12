// Draws the home-screen icons for each app (public/pwa/<app>-<size>.png): app colour + its lucide symbol.
// node scripts/pwa-icons.mjs "$PWD" public/pwa   (needs Playwright)
import { createRequire } from "node:module"; const { chromium } = createRequire(process.cwd() + "/x.js")("playwright");
import path from "node:path";
const root = process.argv[2], out = process.argv[3];
const apps = { crm: ["handshake", "#4f46e5", "#6366f1"], invoice: ["file-text", "#0f766e", "#14b8a6"], projects: ["folder-kanban", "#b45309", "#f59e0b"], accounts: ["landmark", "#6d28d9", "#8b5cf6"], inventory: ["boxes", "#7e22ce", "#a855f7"], hr: ["users-round", "#be185d", "#ec4899"], email: ["mail", "#0369a1", "#0ea5e9"], calendar: ["calendar-days", "#0e7490", "#06b6d4"] };
const br = await chromium.launch();
const page = await br.newPage();
for (const [id, [icon, c1, c2]] of Object.entries(apps)) {

  const src = (await import("node:fs")).readFileSync(path.join(root, "node_modules/lucide-react/dist/esm/icons", icon + ".mjs"), "utf8");
  const nodeTxt = src.match(/node: (\[[\s\S]*?\n  \])/)[1];
  const node = eval(nodeTxt);
  const inner = node.map(([t, a]) => `<${t} ${Object.entries(a).filter(([k]) => k !== "key").map(([k, v]) => `${k}="${v}"`).join(" ")}/>`).join("");
  for (const size of [192, 512, 180]) {
    const g = Math.round(size * 0.46);
    const html = `<html><body style="margin:0"><div style="width:${size}px;height:${size}px;background:linear-gradient(145deg,${c2},${c1});display:grid;place-items:center">
      <svg xmlns="http://www.w3.org/2000/svg" width="${g}" height="${g}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg></div></body></html>`;
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(html);
    await page.screenshot({ path: path.join(out, `${id}-${size}.png`), clip: { x: 0, y: 0, width: size, height: size } });
  }

}
await br.close();
