// Pluggable WhatsApp/SMS sender for escalation alerts.
//
//   WHATSAPP_PROVIDER=console (default) — prints to the server log.
//   WHATSAPP_PROVIDER=twilio — needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and
//     TWILIO_WHATSAPP_FROM (e.g. "whatsapp:+14155238886"). Recipients need a
//     phone number on their user profile, in international format.

export async function sendWhatsApp(toPhone: string, body: string) {
  if (process.env.WHATSAPP_PROVIDER !== "twilio") {
    console.log(`[whatsapp] to=${toPhone}: ${body}`);
    return;
  }
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_WHATSAPP_FROM;
  if (!sid || !token || !fromNumber) throw new Error("Twilio WhatsApp is not fully configured.");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ From: fromNumber, To: `whatsapp:${toPhone}`, Body: body }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Twilio responded ${res.status}`);
}
