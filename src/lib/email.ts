// Pluggable outbound email.
//
//   EMAIL_PROVIDER=console (default) — prints the email to the server log.
//   EMAIL_PROVIDER=resend            — https://resend.com, needs RESEND_API_KEY.
//   EMAIL_PROVIDER=smtp              — any SMTP server (Gmail, Postmark, SES, Zoho…),
//                                      needs SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS.
//
// EMAIL_FROM sets the sender, e.g. "Nucleus OS <no-reply@yourdomain.com>".

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailProvider {
  send(msg: EmailMessage): Promise<void>;
}

function from() {
  return process.env.EMAIL_FROM || "Nucleus OS <no-reply@example.com>";
}

export const consoleProvider: EmailProvider = {
  async send(msg) {
    console.log(`[email] to=${msg.to} subject="${msg.subject}"\n${msg.text}`);
  },
};

export const resendProvider: EmailProvider = {
  async send(msg) {
    const key = process.env.RESEND_API_KEY;
    if (!key) throw new Error("RESEND_API_KEY is not set.");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: from(), to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Resend responded ${res.status}: ${await res.text().catch(() => "")}`);
  },
};

export const smtpProvider: EmailProvider = {
  async send(msg) {
    const nodemailer = await import("nodemailer");
    const port = Number(process.env.SMTP_PORT || 587);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
    await transport.sendMail({ from: from(), to: msg.to, subject: msg.subject, text: msg.text, html: msg.html });
  },
};

export function emailProvider(name = process.env.EMAIL_PROVIDER): EmailProvider {
  switch (name) {
    case "resend":
      return resendProvider;
    case "smtp":
      return smtpProvider;
    default:
      return consoleProvider;
  }
}

export function emailConfigured() {
  return ["resend", "smtp"].includes(process.env.EMAIL_PROVIDER ?? "");
}

export async function sendEmail(msg: EmailMessage) {
  await emailProvider().send(msg);
}
