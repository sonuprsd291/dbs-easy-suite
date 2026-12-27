/**
 * GET /crm-track.js — drop-in tracking script for customer websites.
 *
 *   <script src="https://crm.example.com/crm-track.js" async></script>
 *   <script src="https://crm.example.com/crm-track.js" data-capture="all" async></script>
 *
 * 1. Stores UTM params + click IDs (gclid, gbraid, wbraid, fbclid, ttclid, msclkid)
 *    as first-touch and last-touch cookies for 90 days, plus landing page and referrer.
 * 2. Reads/creates Meta _fbc and _fbp cookies, and reads the Google Analytics client and session IDs.
 * 3. Fills hidden form fields automatically — any input whose name is a tracking key
 *    (e.g. name="utm_source"), or that sits inside an element with class "crm-<key>"
 *    (Gravity Forms: add CSS class `crm-utm_source` to a Hidden field).
 * 4. Optional (data-capture="all", or data-crm-capture on a <form>): also posts every
 *    submitted form straight to the CRM, so no backend changes are needed.
 * 5. window.CRMTrack: get(), submit(fields), eventId() for custom sites and Pixel dedupe.
 */
import { NextRequest } from "next/server";
import { getGa4Config } from "@/lib/config";
import { publicOrigin } from "@/lib/google-login";

const SCRIPT = String.raw`(function () {
  if (window.CRMTrack) return;
  var ENDPOINT = "__ENDPOINT__";
  var GA_ID = "__GA_ID__";
  var DAYS = 90;
  var PARAMS = ["utm_source","utm_medium","utm_campaign","utm_term","utm_content","utm_id","utm_adgroup","utm_ad",
    "adgroup_id","ad_id","placement","network","device","matchtype",
    "gclid","gbraid","wbraid","fbclid","ttclid","msclkid"];
  var CLICK_IDS = ["gclid","gbraid","wbraid","fbclid","ttclid","msclkid"];
  var me = document.currentScript;
  var captureAll = me && me.getAttribute("data-capture") === "all";

  function getCookie(n) {
    var m = document.cookie.match(new RegExp("(?:^|; )" + n.replace(/[.$?*|{}()\[\]\\\/+^]/g, "\\$&") + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }
  function setCookie(n, v, days) {
    var d = new Date(); d.setTime(d.getTime() + days * 864e5);
    var host = location.hostname.split(".");
    var domain = host.length > 2 && !/^\d+$/.test(host[host.length - 1]) ? "; domain=." + host.slice(-2).join(".") : "";
    if (/\.(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(location.hostname)) domain = "; domain=." + host.slice(-3).join(".");
    document.cookie = n + "=" + encodeURIComponent(v) + "; expires=" + d.toUTCString() + "; path=/; SameSite=Lax" + domain;
  }
  function readJSON(n) { try { return JSON.parse(getCookie(n) || "null"); } catch (e) { return null; } }

  // ── 1. capture this visit ────────────────────────────────────────────────
  var qs = new URLSearchParams(location.search);
  var hit = {};
  var hasCampaign = false;
  PARAMS.forEach(function (k) { var v = qs.get(k); if (v) { hit[k] = v.slice(0, 300); hasCampaign = true; } });
  var ref = document.referrer && document.referrer.indexOf(location.host) === -1 ? document.referrer : "";
  if (hasCampaign || ref || !readJSON("_crm_lt")) {
    hit.landing_page = location.href.split("#")[0].slice(0, 1000);
    if (ref) hit.referrer = ref.slice(0, 500);
    hit.ts = Date.now();
    // A new campaign click replaces last-touch; plain internal browsing doesn't
    if (hasCampaign || ref || !readJSON("_crm_lt")) setCookie("_crm_lt", JSON.stringify(hit), DAYS);
    if (!readJSON("_crm_ft")) setCookie("_crm_ft", JSON.stringify(hit), DAYS);
  }

  // ── 2. Meta browser IDs ──────────────────────────────────────────────────
  if (qs.get("fbclid")) {
    var cur = getCookie("_fbc");
    if (!cur || cur.split(".").pop() !== qs.get("fbclid")) setCookie("_fbc", "fb.1." + Date.now() + "." + qs.get("fbclid"), DAYS);
  }
  if (!getCookie("_fbp")) setCookie("_fbp", "fb.1." + Date.now() + "." + Math.floor(Math.random() * 1e10), DAYS);

  // Google Analytics: client ID from _ga, session ID from _ga_<stream> (old GS1 and new GS2 formats).
  // With several GA properties on the page, only the one set in the CRM is used.
  function gaClient() { var m = /(\d+\.\d+)$/.exec(getCookie("_ga") || ""); return m ? m[1] : ""; }
  function gaSession() {
    var names = (document.cookie.match(/(?:^|; )_ga_[A-Z0-9]+(?==)/g) || []).map(function (n) { return n.replace("; ", ""); });
    var own = "_ga_" + GA_ID.replace(/^G-/, "");
    var name = GA_ID ? (names.indexOf(own) > -1 ? own : "") : names.length === 1 ? names[0] : "";
    var m = name && /^GS\d+\.\d+\.s?(\d+)/.exec(getCookie(name) || "");
    return m ? m[1] : "";
  }

  var lastEventId = null;
  function newEventId() { lastEventId = "lead_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); return lastEventId; }

  function get() {
    var lt = readJSON("_crm_lt") || {}, ft = readJSON("_crm_ft");
    var out = {};
    PARAMS.forEach(function (k) { if (lt[k]) out[k] = lt[k]; });
    // Click IDs: keep the most recent one we have ever seen
    CLICK_IDS.forEach(function (k) { if (!out[k] && ft && ft[k]) out[k] = ft[k]; });
    if (lt.landing_page) out.landing_page = lt.landing_page;
    if (lt.referrer) out.referrer = lt.referrer;
    out.fbc = getCookie("_fbc") || "";
    out.fbp = getCookie("_fbp") || "";
    out.ga_client_id = gaClient();
    out.ga_session_id = gaSession();
    out.user_agent = navigator.userAgent;
    out.page_url = location.href.split("#")[0];
    if (ft) out.first_touch = JSON.stringify(ft);
    Object.keys(out).forEach(function (k) { if (!out[k]) delete out[k]; });
    return out;
  }

  // ── 3. fill hidden fields ────────────────────────────────────────────────
  function inputsFor(root, key) {
    var sel = 'input[name="' + key + '"],input[data-crm="' + key + '"],.crm-' + key + ' input,input.crm-' + key;
    return root.querySelectorAll(sel);
  }
  function fill(root) {
    var data = get();
    data.event_id = data.event_id || lastEventId || newEventId();
    Object.keys(data).concat(PARAMS).forEach(function (k) {
      var els = inputsFor(root || document, k);
      for (var i = 0; i < els.length; i++) if (data[k] && !els[i].value) els[i].value = data[k];
    });
  }

  // ── 4. optional auto-capture ─────────────────────────────────────────────
  function labelFor(el) {
    if (el.id) { var l = document.querySelector('label[for="' + el.id + '"]'); if (l) return l.textContent; }
    var wrap = el.closest(".gfield,.elementor-field-group,.form-group,.wpforms-field,label");
    if (wrap) { var t = wrap.querySelector("label,.gfield_label,.elementor-field-label"); if (t) return t.textContent; }
    return el.getAttribute("placeholder") || el.getAttribute("aria-label") || "";
  }
  function collect(form) {
    var out = {};
    var els = form.querySelectorAll("input,select,textarea");
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!el.name || el.disabled || /password|file|submit|button/.test(el.type)) continue;
      if ((el.type === "checkbox" || el.type === "radio") && !el.checked) continue;
      var key = el.name;
      // Generic plugin names (input_3, form_fields[field_1]) → use the visible label
      if (/^(input_\d|form_fields|wpforms|field_\d)/.test(key) || /^\d/.test(key)) {
        if (el.type === "email") key = "email";
        else if (el.type === "tel") key = "phone";
        else key = (labelFor(el) || key).replace(/\*/g, "").trim();
      }
      if (el.value) out[key] = out[key] ? out[key] + ", " + el.value : el.value;
    }
    return out;
  }
  function submit(fields) {
    var body = Object.assign({}, get(), fields || {});
    body.event_id = body.event_id || lastEventId || newEventId();
    var json = JSON.stringify(body);
    // text/plain avoids a CORS preflight; sendBeacon survives page navigation
    if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([json], { type: "text/plain" }))) return Promise.resolve(true);
    return fetch(ENDPOINT, { method: "POST", body: json, headers: { "Content-Type": "text/plain" }, keepalive: true })
      .then(function (r) { return r.ok; }).catch(function () { return false; });
  }
  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!form || form.tagName !== "FORM") return;
    fill(form);
    if (captureAll || form.hasAttribute("data-crm-capture")) {
      if (form.hasAttribute("data-crm-ignore") || form.querySelector('input[type="password"]')) return;
      var f = collect(form);
      if (!f.form_name) f.form_name = form.getAttribute("name") || form.getAttribute("id") || document.title;
      submit(f);
    }
  }, true);

  function init() {
    fill(document);
    if (window.MutationObserver) {
      var t;
      new MutationObserver(function () { clearTimeout(t); t = setTimeout(function () { fill(document); }, 200); })
        .observe(document.body, { childList: true, subtree: true });
    }
    // Gravity Forms AJAX re-renders
    if (window.jQuery) window.jQuery(document).on("gform_post_render", function () { fill(document); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  window.CRMTrack = { get: get, fill: fill, submit: submit, eventId: function () { return lastEventId || newEventId(); } };
})();`;

export async function GET(req: NextRequest) {
  // APP_URL when set: this script is cached and copied onto customer sites, so a forged Host header must not end up in it.
  // The value is JSON-encoded so it can never break out of the string inside the script.
  const body = SCRIPT.replace('"__ENDPOINT__"', JSON.stringify(`${publicOrigin(req)}/api/form`))
    .replace('"__GA_ID__"', JSON.stringify(getGa4Config().measurementId.replace(/[^A-Z0-9-]/g, "")));
  return new Response(body, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
