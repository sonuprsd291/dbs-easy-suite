/**
 * GET /book.js — puts a booking page inside any website.
 *
 *   <div data-dbs-booking="free-consultation"></div>
 *   <script src="https://suite.example.com/book.js" async></script>
 *
 * Passes on the visitor's campaign (UTM tags, click IDs, what crm-track.js remembered) and keeps the frame as
 * tall as its contents.
 */
import { NextRequest } from "next/server";
import { publicOrigin } from "@/lib/google-login";

const SCRIPT = String.raw`(function () {
  if (window.DBSBooking) return;
  var ORIGIN = "__ORIGIN__";
  var frames = [];
  function cookie(n) { var m = document.cookie.match("(?:^|; )" + n + "=([^;]*)"); try { return m ? decodeURIComponent(m[1]) : ""; } catch (e) { return ""; } }
  function campaign() {
    var out = {}, q = new URLSearchParams(location.search), tagged = false;
    q.forEach(function (v, k) { if (/^(utm_[a-z]+|gclid|gbraid|wbraid|fbclid|ttclid|msclkid|adgroup_id|ad_id|placement|network|device|matchtype)$/.test(k)) { out[k] = v.slice(0, 300); tagged = true; } });
    if (!tagged) { try { var lt = JSON.parse(cookie("_crm_lt") || "{}") || {}; for (var k in lt) if (typeof lt[k] === "string") out[k] = lt[k].slice(0, 500); } catch (e) {} }
    if (!out.landing_page) out.landing_page = location.href.split("#")[0].slice(0, 500);
    if (!out.referrer && document.referrer && document.referrer.indexOf(location.host) === -1) out.referrer = document.referrer.slice(0, 500);
    if (cookie("_fbc")) out.fbc = cookie("_fbc");
    if (cookie("_fbp")) out.fbp = cookie("_fbp");
    if (cookie("_ga")) out.ga_client_id = cookie("_ga");
    return out;
  }
  function mount() {
    var els = document.querySelectorAll("[data-dbs-booking]:not([data-dbs-ready])");
    for (var i = 0; i < els.length; i++) {
      var el = els[i], slug = el.getAttribute("data-dbs-booking");
      el.setAttribute("data-dbs-ready", "");
      if (!slug) continue;
      var f = document.createElement("iframe");
      f.src = ORIGIN + "/b/" + encodeURIComponent(slug) + "?embed=1&" + new URLSearchParams(campaign()).toString();
      f.title = el.getAttribute("data-title") || "Book a time";
      f.style.cssText = "width:100%;height:640px;border:0;display:block;border-radius:16px";
      el.appendChild(f); frames.push(f);
    }
  }
  window.addEventListener("message", function (e) {
    var h = e.origin === ORIGIN && e.data && e.data.dbsBooking;
    if (typeof h !== "number" || !(h > 0)) return;
    for (var i = 0; i < frames.length; i++) if (frames[i].contentWindow === e.source) frames[i].style.height = Math.min(h, 4000) + "px";
  });
  window.DBSBooking = { mount: mount };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})();`;

export async function GET(req: NextRequest) {
  // JSON-encoded so the address can never break out of the string inside the script
  return new Response(SCRIPT.replace('"__ORIGIN__"', () => JSON.stringify(new URL(publicOrigin(req)).origin)), {
    headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" },
  });
}
