import { withUser, ok, body, RateLimitError } from "@/lib/api";
import { db } from "@/lib/db";
import { notify } from "@/lib/notify";
import { ForbiddenError, ValidationError } from "@/lib/tasks";
import { getProjectManagers } from "@/lib/permissions";
import { tooManyAttempts, recordFailedAttempt } from "@/lib/rateLimit";

// In-app nudge to a person, optionally about a specific task.
//  - Leads/CEO (Command Center "Ping") can nudge anyone.
//  - Anyone else can nudge the PMs of a task assigned to them (Approvals "Nudge").
// Rate limited per sender/recipient pair.
export const POST = withUser(async (req, user) => {
  const input = await body<{ userId?: string; taskId?: string }>(req);
  const target = input.userId ? await db.user.findFirst({ where: { id: input.userId, archivedAt: null } }) : null;
  if (!target) throw new ValidationError("Person not found.");
  const task = input.taskId ? await db.task.findUnique({ where: { id: input.taskId } }) : null;
  if (!user.isCeo && !user.isLead) {
    const allowed = !!task && task.assigneeId === user.id && (await getProjectManagers(task.projectId)).includes(target.id);
    if (!allowed) throw new ForbiddenError("You can only nudge the approvers of your own tasks.");
  }
  const key = `ping:${user.id}:${target.id}`;
  if (await tooManyAttempts([key])) throw new RateLimitError("You've pinged this person a lot recently. Try again later.");
  await recordFailedAttempt([key]);

  await notify({
    userId: target.id,
    type: "ping",
    title: task ? `${user.name} is asking about “${task.title}”` : `${user.name} pinged you`,
    link: task ? `/tasks/${task.id}` : "/my-work",
  });
  return ok();
});
