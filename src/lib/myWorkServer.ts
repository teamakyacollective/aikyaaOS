import { db } from "./db";
import type { SessionUser } from "./auth";
import type { MyWorkData, Priority, Task } from "./myWorkData";

// Loads the signed-in person's open tasks (plus stage pipelines for the
// verticals they touch) for the My Work view.
export async function loadMyWork(user: SessionUser): Promise<MyWorkData> {
  const tasks = await db.task.findMany({
    where: { assigneeId: user.id, archivedAt: null, completedAt: null, project: { archivedAt: null } },
    include: {
      project: { include: { client: true } },
      vertical: { include: { stages: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } } } },
      stage: true,
      extensionRequests: { where: { status: "pending" }, select: { id: true } },
    },
    orderBy: { dueDate: "asc" },
  });

  const pipelines: MyWorkData["pipelines"] = {};
  for (const t of tasks) {
    pipelines[t.verticalId] ??= t.vertical.stages.map((s) => ({ id: s.id, name: s.name, isTerminal: s.isTerminal }));
  }

  const mapped: Task[] = tasks.map((t) => {
    const first = t.vertical.stages[0]?.id;
    return {
      id: t.id,
      title: t.title,
      client: t.project.client.name,
      project: t.project.name,
      verticalId: t.verticalId,
      vertical: t.vertical.name,
      stageId: t.stageId,
      stage: t.stage.name,
      due: t.dueDate.toISOString(),
      priority: (["urgent", "high", "medium", "low"].includes(t.priority) ? t.priority : "medium") as Priority,
      est: t.estimateHours,
      status: t.stageId === first ? "todo" : "in_progress",
      isTicket: t.isTicket,
      escalation: Math.min(4, Math.max(0, t.escalationLevel)) as Task["escalation"],
      pendingExtension: t.extensionRequests.length > 0,
    };
  });

  return {
    me: { name: user.name.split(/\s+/)[0], fullName: user.name, color: user.avatarColor },
    capacityH: user.capacityHours || 40,
    tasks: mapped,
    pipelines,
  };
}
