import nodemailer from "nodemailer";

let transporter = null;

function getTransporter() {
  const host = (process.env.SMTP_HOST || "").trim();
  const user = (process.env.SMTP_USER || "").trim();
  const pass = (process.env.SMTP_PASS || "").trim();
  if (!host || !user || !pass) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user, pass }
    });
  }
  return transporter;
}

export function isSmtpConfigured() {
  return Boolean(
    (process.env.SMTP_HOST || "").trim() &&
    (process.env.SMTP_USER || "").trim() &&
    (process.env.SMTP_PASS || "").trim()
  );
}

export async function sendOtpEmail(to, otp, purpose) {
  const t = getTransporter();
  if (!t) return { delivered: false };

  const from = (process.env.SMTP_FROM || process.env.SMTP_USER || "").trim();
  const label = purpose === "register" ? "Account Creation" : "Account Login";

  await t.sendMail({
    from,
    to,
    subject: `EventEase Pro — Your ${label} OTP`,
    text: `Your EventEase Pro verification code for ${label} is: ${otp}\n\nThis code expires in 10 minutes. Do not share it with anyone.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:460px;padding:24px;border:1px solid #e5e7eb;border-radius:12px;">
      <h2 style="color:#6d28d9;margin:0 0 12px;">EventEase Pro</h2>
      <p style="color:#374151;">Use the verification code below to complete your <b>${label}</b>:</p>
      <div style="font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;padding:16px;background:#f5f3ff;border-radius:10px;color:#4c1d95;margin:18px 0;">${otp}</div>
      <p style="color:#6b7280;font-size:13px;">This code expires in 10 minutes. If you did not request it, you can safely ignore this email.</p>
    </div>`
  });

  return { delivered: true };
}
