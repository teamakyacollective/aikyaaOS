import { db } from "./db";
import type { SessionUser } from "./auth";
import { getManagedProjectIds, getProjectManagers } from "./permissions";
import { CHANGE_REQUEST_SLUG } from "./constants";
import type { Approval, Decision, Requested } from "./approvalsData";

// Approvals are not stored objects: they're derived from existing items that
// are waiting on someone.
//   stage     — a task sitting in a review stage (Internal review, Review,
//               Code review, QC) in a project you manage
//   extension — a pending extension request in a project you manage
//   ticket    — a ticket in "Triaged" waiting for go-ahead
// Acting performs the real workflow action (see /api/approvals).

export const REVIEW_STAGE = /^(internal review|review|code review|qc)$/i;
export const TICKET_GATE_STAGE = "Triaged";

const KIND_ACTIONS = ["approval_approved", "approval_rejected", "approved", "rejected"];

type ManagedFilter = { projectId?: { in: string[] } };
function scope(managed: string[] | "all"): ManagedFilter {
  return managed === "all" ? {} : { projectId: { in: managed } };
}

async function lastMoveTimes(taskIds: string[]) {
  if (!taskIds.length) return new Map<string, Date>();
  const moves = await db.activityLog.findMany({
    where: { action: "stage_moved", taskId: { in: taskIds } },
    orderBy: { createdAt: "asc" },
    select: { taskId: true, createdAt: true },
  });
  return new Map(moves.map((m) => [m.taskId!, m.createdAt]));
}

async function reviewTasks(where: object) {
  const tasks = await db.task.findMany({
    where: { archivedAt: null, completedAt: null, project: { archivedAt: null }, ...where },
    include: {
      assignee: true,
      project: { include: { client: true } },
      vertical: { include: { stages: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } } } },
      stage: true,
    },
  });
  return tasks.filter((t) =>
    t.isTicket && t.vertical.slug === CHANGE_REQUEST_SLUG ? t.stage.name === TICKET_GATE_STAGE : !t.isTicket && REVIEW_STAGE.test(t.stage.name),
  );
}

function nextStageOf(t: { stageId: string; vertical: { stages: { id: string; name: string }[] } }) {
  const i = t.vertical.stages.findIndex((s) => s.id === t.stageId);
  return i >= 0 ? t.vertical.stages[i + 1] : undefined;
}

export async function loadPendingApprovals(user: SessionUser): Promise<Approval[]> {
  const managed = await getManagedProjectIds(user);
  if (managed !== "all" && !managed.length) return [];
  const [tasks, extensions] = await Promise.all([
    reviewTasks({ ...scope(managed), assigneeId: { not: user.id } }),
    db.extensionRequest.findMany({
      where: { status: "pending", requestedById: { not: user.id }, task: { archivedAt: null, ...scope(managed) } },
      include: { requestedBy: true, task: { include: { project: { include: { client: true } }, vertical: true } } },
    }),
  ]);
  const arrived = await lastMoveTimes(tasks.map((t) => t.id));
  const fromTasks: Approval[] = tasks.map((t) => ({
    id: `${t.isTicket ? "ticket" : "stage"}:${t.id}`,
    kind: t.isTicket ? "ticket" : "stage",
    title: t.title,
    client: t.project.client.name,
    vertical: t.vertical.name,
    stage: t.stage.name,
    nextStage: nextStageOf(t)?.name,
    requester: { name: t.assignee.name, color: t.assignee.avatarColor },
    arrivedAt: (arrived.get(t.id) ?? t.createdAt).toISOString(),
    severity: t.isTicket ? `${t.ticketType ?? "change"} · ${t.priority} priority` : undefined,
    taskId: t.id,
  }));
  const fromExt: Approval[] = extensions.map((e) => ({
    id: `extension:${e.id}`,
    kind: "extension",
    title: e.task.title,
    client: e.task.project.client.name,
    vertical: e.task.vertical.name,
    requester: { name: e.requestedBy.name, color: e.requestedBy.avatarColor },
    arrivedAt: e.createdAt.toISOString(),
    oldDate: e.task.dueDate.toISOString(),
    newDate: e.requestedDate.toISOString(),
    reason: e.reason,
    taskId: e.taskId,
  }));
  return [...fromTasks, ...fromExt];
}

export async function pendingApprovalCount(user: SessionUser): Promise<number> {
  if (!user.isCeo && !user.isLead) {
    // Project owners without a lead role can still have approvals.
    const owns = await db.project.count({ where: { ownerId: user.id, archivedAt: null } });
    if (!owns) return 0;
  }
  return (await loadPendingApprovals(user)).length;
}

export async function loadRequested(user: SessionUser): Promise<Requested[]> {
  const [tasks, extensions] = await Promise.all([
    reviewTasks({ assigneeId: user.id }),
    db.extensionRequest.findMany({
      where: { status: "pending", requestedById: user.id, task: { archivedAt: null } },
      include: { task: { include: { project: { include: { client: true, owner: true } }, vertical: true } } },
    }),
  ]);
  const arrived = await lastMoveTimes(tasks.map((t) => t.id));
  const pms = await db.project.findMany({
    where: { id: { in: tasks.map((t) => t.projectId) } },
    include: { owner: true },
  });
  const pmOf = new Map(pms.map((p) => [p.id, p.owner]));
  return [
    ...tasks.map((t): Requested => {
      const pm = pmOf.get(t.projectId);
      return {
        id: `${t.isTicket ? "ticket" : "stage"}:${t.id}`,
        kind: t.isTicket ? "ticket" : "stage",
        title: t.title,
        client: t.project.client.name,
        vertical: t.vertical.name,
        stage: t.stage.name,
        nextStage: nextStageOf(t)?.name,
        approver: { name: pm?.name ?? "PM", color: pm?.avatarColor ?? "#94a3b8", id: pm?.id },
        sentAt: (arrived.get(t.id) ?? t.createdAt).toISOString(),
        nudgedAt: null,
        taskId: t.id,
      };
    }),
    ...extensions.map((e): Requested => ({
      id: `extension:${e.id}`,
      kind: "extension",
      title: e.task.title,
      client: e.task.project.client.name,
      vertical: e.task.vertical.name,
      approver: { name: e.task.project.owner.name, color: e.task.project.owner.avatarColor, id: e.task.project.owner.id },
      sentAt: e.createdAt.toISOString(),
      nudgedAt: null,
      oldDate: e.task.dueDate.toISOString(),
      newDate: e.requestedDate.toISOString(),
      reason: e.reason,
      taskId: e.taskId,
    })),
  ];
}

export async function loadHistory(user: SessionUser): Promise<Decision[]> {
  const rows = await db.activityLog.findMany({
    where: {
      actorId: user.id,
      OR: [
        { entityType: "approval", action: { in: KIND_ACTIONS } },
        { entityType: "extension_request", action: { in: ["approved", "rejected"] } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const taskIds = rows.map((r) => r.taskId).filter(Boolean) as string[];
  const tasks = await db.task.findMany({ where: { id: { in: taskIds } }, include: { project: { include: { client: true } } } });
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return rows.map((r) => {
    const meta = r.meta ? (JSON.parse(r.meta) as { kind?: string; reason?: string; note?: string }) : {};
    const t = r.taskId ? byId.get(r.taskId) : undefined;
    const approved = r.action === "approved" || r.action === "approval_approved";
    return {
      id: r.id,
      kind: (r.entityType === "extension_request" ? "extension" : meta.kind ?? "stage") as Decision["kind"],
      title: t?.title ?? "Task",
      client: t?.project.client.name ?? "",
      decidedAt: r.createdAt.toISOString(),
      decider: r.actorName,
      action: approved ? "approved" : "rejected",
      from: r.entityType === "extension_request" ? undefined : r.fromValue ?? undefined,
      to: r.entityType === "extension_request" ? (approved ? r.toValue ?? undefined : undefined) : r.toValue ?? undefined,
      reason: meta.reason ?? meta.note,
    };
  });
}

export { getProjectManagers };
