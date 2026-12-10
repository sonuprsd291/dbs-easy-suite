import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { getBrand } from "@/lib/config";
import { detectMail, emailDomain, type SmtpGuess } from "@/lib/mail-detect";
import { sendMail } from "@/lib/mailer";
import { syncCoreMailbox } from "@/lib/email-core";

/**
 * Smart email setup.
 *  { action: "detect", email } → the provider and its SMTP server
 *  { action: "save", email, password, fromName?, host?, port? } → tries the server(s), saves the one that works,
 *    switches email to SMTP and sends a test email to the admin
 */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { action?: string; email?: string; password?: string; fromName?: string; host?: string; port?: number | string };
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!emailDomain(email)) return NextResponse.json({ error: "Enter a full email address, like info@yourcompany.com" }, { status: 400 });
  const info = await detectMail(email);
  if (!info) return NextResponse.json({ error: "Enter a full email address" }, { status: 400 });
  if (b.action === "detect") return NextResponse.json(info);
  if (b.action !== "save") return NextResponse.json({ error: "Unknown action" }, { status: 400 });

  const password = String(b.password ?? "");
  if (!password) return NextResponse.json({ error: "Enter the password" }, { status: 400 });
  let servers: SmtpGuess[] = info.servers;
  if (b.host) {
    const host = String(b.host).trim().toLowerCase(), port = Number(b.port) || 587;
    if (!/^[a-z0-9.-]{3,253}$/.test(host) || port < 1 || port > 65535) return NextResponse.json({ error: "Check the server name and port" }, { status: 400 });
    servers = [{ host, port }];
  }

  let lastCode = "";
  for (const s of servers) {
    const t = nodemailer.createTransport({ host: s.host, port: s.port, secure: s.port === 465, auth: { user: email, pass: password }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
    try {
      await t.verify();
    } catch (e) {
      lastCode = (e as { code?: string }).code ?? "";
      t.close();
      if (lastCode === "EAUTH") break; // the server answered: the password is wrong, other servers won't help
      continue;
    }
    t.close();
    const name = String(b.fromName ?? "").trim().replace(/[<>"\r\n]/g, "").slice(0, 80) || getBrand().name;
    db.settings.setMany({
      "smtp.host": s.host, "smtp.port": String(s.port), "smtp.secure": s.port === 465 ? "true" : "false",
      "smtp.user": email, "smtp.pass": password, "smtp.from": `${name} <${email}>`, "mail.provider": "smtp",
    });
    try { syncCoreMailbox(); } catch { /* Email not in use */ }
    audit(auth.user.id, "email.connect", `${email} via SMTP (${s.host}:${s.port})`);
    let tested = true;
    try { await sendMail({ to: auth.user.email, subject: `${getBrand().name}: email is set up`, text: `Emails from ${getBrand().name} now go out from ${email}.` }); } catch { tested = false; }
    return NextResponse.json({ ok: true, host: s.host, port: s.port, provider: info.label, testedTo: tested ? auth.user.email : null });
  }
  const error = lastCode === "EAUTH"
    ? (info.appPassword ? `The password was refused. ${info.appPassword.why}` : "The email or password was refused. Check them and try again.")
    : `Couldn't reach ${info.label === "Your email host" ? "your mail server" : info.label}. Enter the SMTP server from your email host's help page.`;
  return NextResponse.json({ error, auth: lastCode === "EAUTH", appPassword: info.appPassword ?? null }, { status: 400 });
}
