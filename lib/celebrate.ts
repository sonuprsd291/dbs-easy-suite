/** Small moments of delight: confetti + a toast. Pure DOM so any component can call it. Respects reduced-motion. */
const COLORS = ["#6366f1", "#22c55e", "#f59e0b", "#ec4899", "#38bdf8", "#a78bfa"];

function toast(text: string, action?: { label: string; run: () => void }) {
  const el = document.createElement("div");
  el.textContent = text;
  if (action) {
    const b = document.createElement("button");
    b.textContent = action.label;
    b.style.cssText = "margin-left:12px;color:#a5b4fc;font:700 14px system-ui,sans-serif;background:none;border:0;cursor:pointer;text-decoration:underline";
    b.onclick = () => { action.run(); el.remove(); };
    el.appendChild(b);
  }
  el.setAttribute("role", "status");
  el.style.cssText = "position:fixed;left:50%;bottom:84px;transform:translate(-50%,12px);opacity:0;z-index:9999;padding:10px 16px;border-radius:999px;background:#18181b;color:#fff;font:600 14px system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35);transition:all .25s ease;max-width:90vw;text-align:center";
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = "1"; el.style.transform = "translate(-50%,0)"; });
  setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 300); }, action ? 6000 : 2600);
}

function confetti() {
  const c = document.createElement("canvas");
  c.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9998";
  const dpr = window.devicePixelRatio || 1;
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  document.body.appendChild(c);
  const g = c.getContext("2d");
  if (!g) { c.remove(); return; }
  g.scale(dpr, dpr);
  const parts = Array.from({ length: 140 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120, y: innerHeight * 0.6,
    vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 15 - 6, r: Math.random() * 6 + 3,
    rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, col: COLORS[Math.floor(Math.random() * COLORS.length)],
  }));
  const start = performance.now();
  (function frame(now: number) {
    const t = now - start;
    g.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.45; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.col;
      g.globalAlpha = Math.max(0, 1 - t / 2400);
      g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); g.restore();
    }
    if (t < 2400) requestAnimationFrame(frame); else c.remove();
  })(start);
}

export function celebrate(text: string, big = true, action?: { label: string; run: () => void }) {
  if (typeof document === "undefined") return;
  toast(text, action);
  try { if (big && !matchMedia("(prefers-reduced-motion: reduce)").matches) confetti(); } catch { /* decoration only */ }
}
