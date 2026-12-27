"use client";

import { useEffect, useState } from "react";

export default function SnippetPage() {
  // Same on the server and the first browser render (no hydration mismatch); the real address once mounted
  const [origin, setOrigin] = useState("https://your-crm-domain.com");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const [copied, setCopied] = useState<"iframe" | "js" | null>(null);

  const iframeSnippet = `<iframe
  src="${origin}/form"
  width="100%"
  height="600"
  frameborder="0"
  style="border:none;border-radius:12px;"
  title="Contact Form"
></iframe>`;

  const jsSnippet = `<div id="crm-form"></div>
<script>
  (function() {
    var iframe = document.createElement('iframe');
    // Pass this page's UTM params + click IDs + Meta cookies into the form
    var q = new URLSearchParams(window.location.search);
    var c = function (n) { var m = document.cookie.match('(?:^|; )' + n + '=([^;]*)'); return m ? decodeURIComponent(m[1]) : ''; };
    if (c('_fbc')) q.set('fbc', c('_fbc'));
    if (c('_fbp')) q.set('fbp', c('_fbp'));
    var ga = c('_ga').match(/(\\d+\\.\\d+)$/);
    if (ga) q.set('ga_client_id', ga[1]);
    q.set('landing_page', location.href.split('?')[0]);
    iframe.src = '${origin}/form?' + q.toString();
    iframe.width = '100%';
    iframe.height = '600';
    iframe.frameBorder = '0';
    iframe.style.border = 'none';
    iframe.style.borderRadius = '12px';
    document.getElementById('crm-form').appendChild(iframe);
  })();
</script>`;

  function copy(text: string, key: "iframe" | "js") {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    });
  }

  return (
    <div style={{
      minHeight: "100vh",
      padding: "40px 20px",
      fontFamily: "system-ui, -apple-system, sans-serif",
      maxWidth: 720,
      margin: "0 auto",
    }}>
      <h1 style={{ fontSize: 24, fontWeight: 700, margin: "0 0 6px" }}>Embed your lead form</h1>
      <p style={{ color: "#6b7280", marginBottom: 32 }}>
        Copy one of the snippets below and paste it into any website.
        UTM parameters are captured automatically.
      </p>

      <div style={{ marginBottom: 12 }}>
        <label style={{ fontSize: 13, fontWeight: 600, display: "block", marginBottom: 6 }}>
          Your CRM domain
        </label>
        <input
          value={origin}
          onChange={(e) => setOrigin(e.target.value)}
          style={{
            padding: "8px 12px",
            border: "1px solid #d1d5db",
            borderRadius: 8,
            fontSize: 14,
            width: "100%",
            maxWidth: 400,
            boxSizing: "border-box",
          }}
        />
      </div>

      <SnippetBlock
        title="Option A — Simple iframe"
        code={iframeSnippet}
        onCopy={() => copy(iframeSnippet, "iframe")}
        copied={copied === "iframe"}
      />

      <SnippetBlock
        title="Option B — JavaScript (auto-forwards UTM params)"
        code={jsSnippet}
        onCopy={() => copy(jsSnippet, "js")}
        copied={copied === "js"}
        note="Use this when your landing page already has UTM params in the URL — they'll be forwarded to the form automatically."
      />

      <div style={{
        marginTop: 40,
        padding: "16px 20px",
        background: "#f0fdf4",
        borderRadius: 10,
        border: "1px solid #bbf7d0",
      }}>
        <p style={{ margin: 0, fontSize: 14, color: "#166534" }}>
          <strong>Preview the form →</strong>{" "}
          <a href="/form" target="_blank" rel="noreferrer" style={{ color: "#16a34a" }}>
            {origin}/form
          </a>
        </p>
      </div>
    </div>
  );
}

function SnippetBlock({
  title, code, onCopy, copied, note,
}: {
  title: string;
  code: string;
  onCopy: () => void;
  copied: boolean;
  note?: string;
}) {
  return (
    <div style={{ marginBottom: 32 }}>
      <h2 style={{ fontSize: 15, fontWeight: 600, margin: "0 0 8px" }}>{title}</h2>
      {note && <p style={{ fontSize: 13, color: "#6b7280", margin: "0 0 10px" }}>{note}</p>}
      <div style={{ position: "relative" }}>
        <pre style={{
          background: "#1e293b",
          color: "#e2e8f0",
          padding: "16px 20px",
          borderRadius: 10,
          fontSize: 12.5,
          lineHeight: 1.6,
          overflowX: "auto",
          margin: 0,
          whiteSpace: "pre-wrap",
          wordBreak: "break-all",
        }}>
          {code}
        </pre>
        <button
          onClick={onCopy}
          style={{
            position: "absolute",
            top: 10,
            right: 10,
            padding: "5px 12px",
            background: copied ? "#10b981" : "#6366f1",
            color: "#fff",
            border: "none",
            borderRadius: 6,
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
            transition: "background .15s",
          }}
        >
          {copied ? "Copied!" : "Copy"}
        </button>
      </div>
    </div>
  );
}
