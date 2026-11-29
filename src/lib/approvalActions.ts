import { db } from "./db";
import type { SessionUser } from "./auth";
import { canManageProject } from "./permissions";
import { moveTaskStage, decideExtension, ValidationError, ForbiddenError } from "./tasks";
import { logActivity } from "./activity";
import { notify } from "./notify";
import { REVIEW_STAGE, TICKET_GATE_STAGE } from "./approvalsServer";

// Performs an approval decision from the Approvals inbox.
//   stage:<taskId>     approve → next stage; reject → back one stage
//   ticket:<taskId>    approve → next stage (Approved); reject → ticket archived
//   extension:<reqId>  approve/reject the extension request (moves the deadline)
// Rejections require a reason, which is also posted as a task comment.
export async function decideApproval(actor: SessionUser, id: string, approve: boolean, reason?: string) {
  const [kind, targetId] = id.split(":");
  const why = reason?.trim();
  if (!approve && !why) throw new ValidationError("A reason is required to reject.");

  if (kind === "extension") {
    await decideExtension(actor, targetId, approve, why);
    return;
  }
  if (kind !== "stage" && kind !== "ticket") throw new ValidationError("Unknown approval type.");

  const task = await db.task.findFirst({
    where: { id: targetId, archivedAt: null },
    include: { stage: true, project: true, vertical: { include: { stages: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } } } } },
  });
  if (!task) throw new ValidationError("Task not found.");
  if (!(await canManageProject(actor, task.projectId))) throw new ForbiddenError("Only the PM, a lead in scope, or CEO can decide this.");
  const gated = kind === "ticket" ? task.isTicket && task.stage.name === TICKET_GATE_STAGE : REVIEW_STAGE.test(task.stage.name);
  if (!gated) throw new ValidationError("This item is no longer waiting for approval.");

  const i = task.vertical.stages.findIndex((s) => s.id === task.stageId);
  let to: string | undefined;
  if (approve) {
    const next = task.vertical.stages[i + 1];
    if (!next) throw new ValidationError("There is no next stage.");
    await moveTaskStage(actor, task.id, next.id);
    to = next.name;
  } else if (kind === "stage") {
    const prev = task.vertical.stages[i - 1];
    if (prev) {
      await moveTaskStage(actor, task.id, prev.id);
      to = prev.name;
    }
  } else {
    await db.task.update({ where: { id: task.id }, data: { archivedAt: new Date() } });
    to = "Rejected";
  }

  if (why) await db.comment.create({ data: { entityType: "task", entityId: task.id, authorId: actor.id, body: `${approve ? "Approved" : "Rejected"}: ${why}` } });
  await logActivity({
    actorId: actor.id,
    actorName: actor.name,
    entityType: "approval",
    entityId: task.id,
    action: approve ? "approval_approved" : "approval_rejected",
    fromValue: task.stage.name,
    toValue: to ?? null,
    meta: { kind, reason: why },
    projectId: task.projectId,
    clientId: task.project.clientId,
    taskId: task.id,
  });
  if (task.assigneeId !== actor.id) {
    await notify({
      userId: task.assigneeId,
      type: "approval",
      title: `${approve ? "Approved" : "Sent back"}: ${task.title}`,
      body: why,
      link: `/tasks/${task.id}`,
    });
  }
}
