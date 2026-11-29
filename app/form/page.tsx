"use client";

import { useEffect, useRef, useState } from "react";
import { SelectField } from "@/components/ui/select-field";

const brandName = process.env.NEXT_PUBLIC_BRAND_NAME || "DBS Easy Business Suite";
const brandColor = process.env.NEXT_PUBLIC_BRAND_COLOR || "#2563eb";

export default function LeadFormPage() {
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [error, setError] = useState("");
  const utmRef = useRef<Record<string, string>>({});
  const [fields, setFields] = useState<{ key: string; label: string; type: string; options: string[] }[]>([]);

  useEffect(() => {
    fetch("/api/form/fields", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((f) => Array.isArray(f) && setFields(f))
      .catch(() => {});
  }, []);

  useEffect(() => {
    // Every URL param is passed through; the server maps utm_*, gclid, fbclid, fbc, fbp, etc.
    const captured: Record<string, string> = Object.fromEntries(new URLSearchParams(window.location.search));
    // Inside an iframe the parent page is the real landing page
    if (!captured.landing_page) captured.landing_page = document.referrer || window.location.href;
    utmRef.current = captured;
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("loading");
    setError("");

    const fd = new FormData(e.currentTarget);
    const utm = utmRef.current;

    const payload = {
      ...utm,
      name: fd.get("name") as string,
      phone: fd.get("phone") as string,
      email: fd.get("email") as string,
      company: fd.get("company") as string,
      message: fd.get("notes") as string,
      form_name: utm.form_name || "CRM hosted form",
      custom: Object.fromEntries(fields.map((f) => [f.key, String(fd.get(`cf_${f.key}`) ?? "")])),
      _hp: fd.get("website") as string, // honeypot
    };

    try {
      const res = await fetch("/api/form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Submission failed");
      }
      setStatus("success");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setStatus("error");
    }
  }

  return (
    <div style={{
      minHeight: "100vh",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "24px 16px",
      fontFamily: "system-ui, -apple-system, sans-serif",
      background: "var(--bg, #f9fafb)",
      color: "var(--fg, #111827)",
    }}>
      <div style={{
        width: "100%",
        maxWidth: 480,
        background: "var(--card, #ffffff)",
        borderRadius: 12,
        boxShadow: "0 1px 3px rgba(0,0,0,.1), 0 4px 12px rgba(0,0,0,.06)",
        padding: "32px 28px",
      }}>
        {status === "success" ? (
          <div style={{ textAlign: "center", padding: "16px 0" }}>
            <div style={{ fontSize: 48, marginBottom: 12 }}>✅</div>
            <h2 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 700 }}>Got it!</h2>
            <p style={{ margin: 0, color: "#6b7280" }}>We&apos;ll be in touch soon.</p>
          </div>
        ) : (
          <>
            <h1 style={{ margin: "0 0 4px", fontSize: 22, fontWeight: 700 }}>{brandName}</h1>
            <p style={{ margin: "0 0 24px", color: "#6b7280", fontSize: 14 }}>
              Fill in your details and we&apos;ll reach out shortly.
            </p>

            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <Field label="Full name *" name="name" type="text" placeholder="Ravi Sharma" required />
              <Field label="Phone" name="phone" type="tel" placeholder="+91 98765 43210" />
              <Field label="Email" name="email" type="email" placeholder="you@example.com" />
              <Field label="Company" name="company" type="text" placeholder="Sharma Traders" />

              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "#374151" }}>Message</label>
                <textarea
                  name="notes"
                  placeholder="Anything you'd like us to know…"
                  rows={3}
                  style={inputStyle}
                />
              </div>

              {fields.map((f) => (
                <div key={f.key} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <label style={{ fontSize: 13, fontWeight: 600, color: "#374151" }}>{f.label}</label>
                  {f.type === "long_text" ? (
                    <textarea name={`cf_${f.key}`} rows={3} style={inputStyle} />
                  ) : f.type === "select" ? (
                    <SelectField name={`cf_${f.key}`} defaultValue="" style={selectStyle}>
                      <option value="">Select…</option>
                      {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </SelectField>
                  ) : (
                    <input name={`cf_${f.key}`} style={inputStyle}
                      type={f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "url" ? "url" : "text"} />
                  )}
                </div>
              ))}

              {/* Honeypot: hidden from people, bots fill it in */}
              <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true"
                style={{ position: "absolute", left: "-9999px", width: 1, height: 1, opacity: 0 }} />

              {status === "error" && (
                <p style={{ margin: 0, color: "#ef4444", fontSize: 13 }}>{error}</p>
              )}

              <button
                type="submit"
                disabled={status === "loading"}
                style={{
                  marginTop: 4,
                  padding: "11px 0",
                  background: status === "loading" ? brandColor + "99" : brandColor,
                  color: "#fff",
                  border: "none",
                  borderRadius: 8,
                  fontSize: 15,
                  fontWeight: 600,
                  cursor: status === "loading" ? "not-allowed" : "pointer",
                  transition: "background .15s",
                }}
              >
                {status === "loading" ? "Submitting…" : "Submit"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  padding: "9px 12px",
  border: "1px solid #d1d5db",
  borderRadius: 8,
  fontSize: 14,
  outline: "none",
  width: "100%",
  boxSizing: "border-box",
  fontFamily: "inherit",
  background: "transparent",
  color: "inherit",
};

function Field({
  label, name, type, placeholder, required,
}: {
  label: string; name: string; type: string; placeholder?: string; required?: boolean;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <label style={{ fontSize: 13, fontWeight: 600, color: "#374151" }}>{label}</label>
      <input
        name={name}
        type={type}
        placeholder={placeholder}
        required={required}
        style={inputStyle}
      />
    </div>
  );
}

const selectStyle: React.CSSProperties = {
  ...inputStyle,
  appearance: "none",
  WebkitAppearance: "none",
  paddingRight: 34,
  cursor: "pointer",
  backgroundImage:
    "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='m6 9 6 6 6-6'/></svg>\")",
  backgroundRepeat: "no-repeat",
  backgroundPosition: "right 10px center",
};
