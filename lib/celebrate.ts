/** Small moments of delight: confetti + a toast. Pure DOM so any component can call it. Respects reduced-motion. */
import { toast } from "@/lib/toast";

const COLORS = ["#2563eb", "#22c55e", "#f59e0b", "#ec4899", "#38bdf8", "#a78bfa"];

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
