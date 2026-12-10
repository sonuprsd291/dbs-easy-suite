/**
 * On-screen notices, drawn with plain DOM so any component (or non-React code) can call them.
 * - notify(): an alert card (new lead, WhatsApp message, task…) top-right, stacked, with Open/close.
 * - toast(): a short confirmation pill at the bottom ("Deal won", "Notifications are on").
 * Colours come from the app's theme variables, so both work in light and dark mode.
 */

export type NotifyKind = "lead" | "message" | "task" | "won" | "info";
type Action = { label: string; run: () => void };

const KIND: Record<NotifyKind, { color: string; bg: string; path: string }> = {
  // Icons: lucide user-plus, message-circle, check-square, trophy, bell (24×24 strokes)
  lead: { color: "#2563eb", bg: "rgba(37,99,235,.12)", path: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6" },
  message: { color: "#16a34a", bg: "rgba(22,163,74,.12)", path: "M7.9 20A9 9 0 1 0 4 16.1L2 22Z" },
  task: { color: "#d97706", bg: "rgba(217,119,6,.12)", path: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" },
  won: { color: "#db2777", bg: "rgba(219,39,119,.12)", path: "M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z" },
  info: { color: "#6366f1", bg: "rgba(99,102,241,.12)", path: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" },
};

const reduced = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

function stack(): HTMLElement {
  let s = document.getElementById("app-notices");
  if (!s) {
    s = document.createElement("div");
    s.id = "app-notices";
    s.setAttribute("aria-live", "polite");
    s.style.cssText = "position:fixed;z-index:9999;display:flex;flex-direction:column;gap:10px;pointer-events:none;" +
      (innerWidth < 640 ? "left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 12px)" : "right:20px;top:20px;width:380px");
    document.body.appendChild(s);
  }
  return s;
}

function svg(path: string, color: string, size = 18) {
  const ns = "http://www.w3.org/2000/svg";
  const el = document.createElementNS(ns, "svg");
  el.setAttribute("viewBox", "0 0 24 24"); el.setAttribute("width", String(size)); el.setAttribute("height", String(size));
  el.setAttribute("fill", "none"); el.setAttribute("stroke", color); el.setAttribute("stroke-width", "2");
  el.setAttribute("stroke-linecap", "round"); el.setAttribute("stroke-linejoin", "round"); el.setAttribute("aria-hidden", "true");
  for (const d of path.split(/(?=M)/)) { const p = document.createElementNS(ns, "path"); p.setAttribute("d", d); el.appendChild(p); }
  return el;
}

/** Name, logo and colour from Settings → Company profile, so alerts look like they come from your own app. Set by the app shell. */
let brand: { name: string; logo: string; color: string } = { name: "", logo: "", color: "#2563eb" };
export function setNoticeBrand(b: { name?: string; logo?: string; color?: string }) {
  brand = { name: b.name || brand.name, logo: b.logo ?? brand.logo, color: b.color || brand.color };
}

/** The app's icon: the logo on a white tile, or the first letter on the brand colour (as in the sidebar). */
function appIcon(size: number) {
  const tile = document.createElement("div");
  tile.setAttribute("aria-hidden", "true");
  tile.style.cssText = `flex:none;width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.26)}px;overflow:hidden;display:grid;place-items:center;` +
    (brand.logo ? "background:#fff;box-shadow:inset 0 0 0 1px rgba(15,23,42,.08)" : `background:${brand.color};color:#fff;font:700 ${Math.round(size * 0.5)}px/1 inherit;font-family:inherit`);
  if (brand.logo) {
    const img = document.createElement("img");
    img.src = brand.logo; img.alt = "";
    img.style.cssText = "width:82%;height:82%;object-fit:contain";
    img.onerror = () => { img.remove(); tile.style.background = brand.color; tile.style.color = "#fff"; tile.textContent = (brand.name[0] || "•").toUpperCase(); };
    tile.appendChild(img);
  } else tile.textContent = (brand.name[0] || "•").toUpperCase();
  return tile;
}

/**
 * An alert card styled like a phone/desktop notification: the app's icon and name with the time on top,
 * then the title and a two-line preview, Open and close. Stays while hovered.
 */
export function notify(o: { title: string; body?: string; kind?: NotifyKind; action?: Action; more?: number; duration?: number }) {
  if (typeof document === "undefined") return;
  const accent = brand.color || KIND[o.kind ?? "info"].color;
  const s = stack();
  while (s.children.length >= 3) s.lastElementChild?.remove();

  const card = document.createElement("div");
  card.setAttribute("role", "status");
  card.style.cssText = "pointer-events:auto;display:flex;flex-direction:column;gap:6px;padding:12px 14px 14px;border-radius:20px;" +
    "background:color-mix(in srgb,var(--card,#fff) 86%,transparent);-webkit-backdrop-filter:blur(24px) saturate(1.8);backdrop-filter:blur(24px) saturate(1.8);" +
    "color:var(--foreground,#0f172a);border:1px solid color-mix(in srgb,var(--border,#e5e7eb) 70%,transparent);" +
    "box-shadow:0 18px 40px -12px rgba(15,23,42,.3),0 2px 8px rgba(15,23,42,.06);font:14px/1.35 inherit;" +
    `cursor:${o.action ? "pointer" : "default"};transition:transform .3s cubic-bezier(.22,1,.36,1),opacity .25s;` +
    (reduced() ? "" : "transform:translateY(-14px) scale(.97);opacity:0;");
  card.style.fontFamily = "inherit";

  // Top line: app icon, app name, time, close (like Android / macOS)
  const top = document.createElement("div");
  top.style.cssText = "display:flex;align-items:center;gap:8px;min-width:0";
  const app = document.createElement("span");
  app.textContent = brand.name || "Notification";
  app.style.cssText = "min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:500;color:var(--muted-foreground,#64748b)";
  const when = document.createElement("span");
  when.textContent = "· now";
  when.style.cssText = "flex:1;white-space:nowrap;font-size:12px;color:var(--muted-foreground,#64748b)";
  const close = document.createElement("button");
  close.type = "button";
  close.setAttribute("aria-label", "Dismiss");
  close.style.cssText = "flex:none;margin:-4px -6px -4px 0;padding:4px;border-radius:999px;border:0;background:none;color:var(--muted-foreground,#64748b);cursor:pointer;line-height:0";
  close.appendChild(svg("M18 6 6 18M6 6l12 12", "currentColor", 15));
  top.append(appIcon(20), app, when, close);

  const text = document.createElement("div");
  text.style.cssText = "min-width:0;padding-left:28px";
  const t = document.createElement("div");
  t.textContent = o.title;
  t.style.cssText = "font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
  text.appendChild(t);
  if (o.body) {
    const b = document.createElement("div");
    b.textContent = o.body;
    b.style.cssText = "margin-top:1px;font-size:13px;color:var(--muted-foreground,#64748b);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word";
    text.appendChild(b);
  }
  if (o.more) {
    const m = document.createElement("div");
    m.textContent = `+ ${o.more} more in notifications`;
    m.style.cssText = "margin-top:4px;font-size:12px;color:var(--muted-foreground,#64748b)";
    text.appendChild(m);
  }
  if (o.action) {
    const row = document.createElement("div");
    row.style.cssText = "margin-top:10px;display:flex;gap:8px";
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = o.action.label;
    open.style.cssText = `padding:6px 14px;border-radius:999px;border:0;background:${accent};color:#fff;font:600 12px inherit;font-family:inherit;cursor:pointer`;
    row.appendChild(open);
    text.appendChild(row);
  }

  card.append(top, text);
  s.prepend(card);
  requestAnimationFrame(() => { card.style.transform = "none"; card.style.opacity = "1"; });

  let timer: ReturnType<typeof setTimeout> | null = null;
  const remove = () => {
    if (timer) clearTimeout(timer);
    card.style.opacity = "0"; card.style.transform = "translateY(-10px) scale(.98)";
    setTimeout(() => card.remove(), 220);
  };
  const arm = () => { timer = setTimeout(remove, o.duration ?? (o.action ? 9000 : 5000)); };
  card.addEventListener("mouseenter", () => { if (timer) clearTimeout(timer); });
  card.addEventListener("mouseleave", arm);
  close.addEventListener("click", (e) => { e.stopPropagation(); remove(); });
  if (o.action) card.addEventListener("click", () => { o.action!.run(); remove(); });
  arm();
}

/** A short confirmation at the bottom of the screen. */
export function toast(text: string, action?: Action) {
  if (typeof document === "undefined") return;
  document.getElementById("app-toast")?.remove();
  const el = document.createElement("div");
  el.id = "app-toast";
  el.setAttribute("role", "status");
  el.style.cssText = "position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 84px);z-index:9999;display:flex;align-items:center;gap:10px;" +
    "max-width:min(92vw,520px);padding:10px 12px 10px 16px;border-radius:14px;background:var(--foreground,#0f172a);color:var(--background,#fff);" +
    "font:500 14px/1.35 inherit;font-family:inherit;box-shadow:0 12px 30px -6px rgba(0,0,0,.35);transition:transform .25s cubic-bezier(.22,1,.36,1),opacity .25s;" +
    (reduced() ? "transform:translateX(-50%)" : "transform:translate(-50%,10px);opacity:0");
  const t = document.createElement("span");
  t.textContent = text;
  t.style.cssText = "min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
  el.appendChild(t);
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = action.label;
    b.style.cssText = "flex:none;padding:5px 10px;border-radius:8px;border:0;background:rgba(127,127,127,.25);color:inherit;font:600 13px inherit;font-family:inherit;cursor:pointer";
    b.onclick = () => { action.run(); el.remove(); };
    el.appendChild(b);
  }
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = "1"; el.style.transform = "translateX(-50%)"; });
  setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 260); }, action ? 6000 : 2800);
}
