import { db } from "./db";
import { sendEmail } from "./email";
import { sendWhatsApp } from "./whatsapp";
import { appUrl } from "./env";
import { BRAND } from "./brand";

// Notification fan-out. Every notification is stored as a Notification row
// per channel (so delivery is auditable); in-app rows power the Inbox, and
// email/WhatsApp are dispatched through the pluggable providers in
// src/lib/email.ts and src/lib/whatsapp.ts. A failed external send never
// blocks the in-app notification.

export interface NotifyInput {
  userId: string;
  type: string;
  title: string;
  body?: string;
  link?: string;
  channels?: ("in_app" | "email" | "whatsapp")[];
}

export async function notify(input: NotifyInput) {
  const channels = input.channels ?? ["in_app"];
  await db.notification.createMany({
    data: channels.map((channel) => ({
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body ?? null,
      link: input.link ?? null,
      channel,
    })),
  });

  const external = channels.filter((c) => c !== "in_app");
  if (!external.length) return;
  const user = await db.user.findUnique({ where: { id: input.userId }, select: { email: true, phone: true, archivedAt: true } });
  if (!user || user.archivedAt) return;
  const link = input.link ? `${appUrl()}${input.link}` : null;
  const text = [input.body, link].filter(Boolean).join("\n\n");

  await Promise.all(
    external.map(async (channel) => {
      try {
        if (channel === "email") {
          await sendEmail({ to: user.email, subject: `[${BRAND.productName}] ${input.title}`, text: text || input.title });
        } else if (channel === "whatsapp" && user.phone) {
          await sendWhatsApp(user.phone, `${input.title}${text ? `\n${text}` : ""}`);
        }
      } catch (err) {
        console.error(`[notify:${channel}] failed for user ${input.userId}:`, err);
      }
    }),
  );
}

export async function notifyMany(userIds: string[], input: Omit<NotifyInput, "userId">) {
  for (const userId of [...new Set(userIds)]) {
    await notify({ ...input, userId });
  }
}
