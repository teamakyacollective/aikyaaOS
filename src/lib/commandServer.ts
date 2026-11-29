import { db } from "./db";
import type { SessionUser } from "./auth";
import { getVisibleProjectIds } from "./permissions";
import { computeHealth } from "./projects";
import { ROLE_LABELS, type Role } from "./constants";
import type { CommandData, Task as CTask } from "./commandData";

// Loads the Command Center primitives from the database. Every number on the
// page is derived from these on the client (see src/lib/commandData.ts).

const DAY = 86400000;

function startOfWeek(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // Monday = 0
  return new Date(x.getTime() - dow * DAY);
}

export function onTimeRate(tasks: { dueDate: Date; completedAt: Date | null }[]) {
  const done = tasks.filter((t) => t.completedAt);
  if (!done.length) return 0;
  return Math.round((done.filter((t) => t.completedAt! <= t.dueDate).length / done.length) * 100);
}

export async function loadCommandData(user: SessionUser, now = new Date()): Promise<CommandData> {
  const visible = await getVisibleProjectIds(user);
  const projectFilter = visible === "all" ? {} : { id: { in: visible } };
  const taskProjectFilter = visible === "all" ? {} : { projectId: { in: visible } };
  const weekStart = startOfWeek(now);
  const weekEnd = new Date(weekStart.getTime() + 7 * DAY);
  const lastWeekStart = new Date(weekStart.getTime() - 7 * DAY);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const seeMoney = user.isCeo || user.isFinance;

  const [divisions, projects, tasks, users, deals, invoices, extensions, completedRecently, moves, monthInvoices, monthPayments] =
    await Promise.all([
      db.division.findMany({ where: { archivedAt: null }, orderBy: { sortOrder: "asc" } }),
      db.project.findMany({
        where: { ...projectFilter, archivedAt: null, status: "active" },
        include: {
          client: { include: { division: true } },
          milestones: { where: { archivedAt: null, status: "pending" }, orderBy: { dueDate: "asc" } },
          verticals: { include: { vertical: true } },
        },
      }),
      db.task.findMany({
        where: {
          ...taskProjectFilter,
          archivedAt: null,
          project: { archivedAt: null },
          OR: [{ completedAt: null }, { completedAt: { gte: new Date(now.getTime() - 7 * DAY) } }],
        },
        include: { project: { include: { client: { include: { division: true } } } }, vertical: true, stage: true },
      }),
      db.user.findMany({ where: { archivedAt: null }, include: { roleAssignments: true }, orderBy: { name: "asc" } }),
      db.deal.findMany({ where: { archivedAt: null }, include: { client: { include: { division: true } } } }),
      seeMoney
        ? db.invoice.findMany({
            where: { archivedAt: null, status: { in: ["sent", "partial", "overdue"] } },
            include: { client: { include: { division: true } }, payments: true },
          })
        : Promise.resolve([]),
      db.extensionRequest.findMany({
        where: { status: "pending", task: { ...taskProjectFilter, archivedAt: null } },
        include: { task: true },
      }),
      db.task.findMany({
        where: { ...taskProjectFilter, archivedAt: null, completedAt: { gte: lastWeekStart } },
        select: { dueDate: true, completedAt: true },
      }),
      db.activityLog.findMany({
        where: { action: "stage_moved", createdAt: { gte: new Date(now.getTime() - 30 * DAY) }, ...(visible === "all" ? {} : { projectId: { in: visible } }) },
        orderBy: { createdAt: "asc" },
        select: { taskId: true, fromValue: true, createdAt: true },
      }),
      seeMoney ? db.invoice.findMany({ where: { archivedAt: null, issueDate: { gte: monthStart }, status: { not: "draft" } }, select: { total: true } }) : Promise.resolve([]),
      seeMoney ? db.payment.findMany({ where: { paidAt: { gte: monthStart } }, select: { amount: true } }) : Promise.resolve([]),
    ]);

  // ---- tasks ----
  const cTasks: CTask[] = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    assigneeId: t.assigneeId,
    businessId: t.project.clientId,
    projectId: t.projectId,
    division: t.project.client.division.slug,
    vertical: t.vertical.name,
    stage: t.stage.name,
    status: t.completedAt ? "done" : "in_progress",
    due: t.dueDate.toISOString(),
    completedAt: t.completedAt?.toISOString(),
    escalation: Math.min(4, Math.max(0, t.escalationLevel)) as CTask["escalation"],
  }));

  // ---- people: weekly load = estimates of open work due by the end of this week ----
  const loadBy = new Map<string, number>();
  for (const t of tasks) {
    if (t.completedAt || t.dueDate >= weekEnd) continue;
    loadBy.set(t.assigneeId, (loadBy.get(t.assigneeId) ?? 0) + t.estimateHours);
  }
  const people = users.map((u) => {
    const top = u.roleAssignments.map((r) => r.role as Role).sort((a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b))[0];
    return {
      id: u.id,
      name: u.name,
      role: u.title ?? (top ? ROLE_LABELS[top] : "Team member"),
      color: u.avatarColor,
      loadH: Math.round((loadBy.get(u.id) ?? 0) * 10) / 10,
      capacityH: u.capacityHours || 40,
    };
  });

  // ---- projects ----
  const soon = new Date(now.getTime() + 48 * 3600 * 1000);
  const cProjects = projects.map((p) => {
    const own = tasks.filter((t) => t.projectId === p.id);
    const overdueCount = own.filter((t) => !t.completedAt && t.dueDate < now).length;
    const slippedMilestones = p.milestones.filter((m) => m.dueDate < now).length;
    const dueSoonUntouched = own.filter((t) => !t.completedAt && t.dueDate >= now && t.dueDate < soon && t.stage.sortOrder === 0).length;
    const next = p.milestones[0];
    return {
      id: p.id,
      name: p.name,
      businessId: p.clientId,
      division: p.client.division.slug,
      health: computeHealth({ overdueCount, slippedMilestones, dueSoonUntouched }),
      milestone: { name: next?.title ?? "No open milestone", date: next?.dueDate.toISOString() ?? "" },
      verticals: p.verticals.map((pv) => {
        const vt = own.filter((t) => t.verticalId === pv.verticalId);
        const done = vt.filter((t) => t.completedAt).length;
        return { name: pv.vertical.name, progress: vt.length ? Math.round((done / vt.length) * 100) : 0 };
      }),
    };
  });

  // ---- businesses (clients that have something to show) ----
  const clientMap = new Map<string, { id: string; name: string; division: string; kind: "client" | "brand" | "product" | "program" }>();
  const addClient = (c: { id: string; name: string; kind: string; division: { slug: string } }) =>
    clientMap.set(c.id, { id: c.id, name: c.name, division: c.division.slug, kind: c.kind === "internal" ? "brand" : "client" });
  projects.forEach((p) => addClient(p.client));
  deals.forEach((d) => d.client && addClient(d.client));
  invoices.forEach((i) => addClient(i.client));

  // ---- money ----
  const cInvoices = invoices.map((i) => {
    const paid = i.payments.reduce((s, p) => s + p.amount, 0);
    const overdue = i.status === "overdue" || (i.dueDate < now && paid < i.total);
    return {
      id: i.id,
      businessId: i.clientId,
      division: i.client.division.slug,
      label: i.number,
      amount: Math.max(0, i.total - paid),
      status: (overdue ? "overdue" : "sent") as "overdue" | "sent",
      due: i.dueDate.toISOString(),
    };
  });

  // ---- trends ----
  const thisWeek = completedRecently.filter((t) => t.completedAt! >= weekStart);
  const lastWeek = completedRecently.filter((t) => t.completedAt! < weekStart);
  const stageTotals = new Map<string, { total: number; count: number }>();
  const lastMove = new Map<string, Date>();
  for (const m of moves) {
    if (!m.taskId || !m.fromValue) continue;
    const prev = lastMove.get(m.taskId);
    if (prev) {
      const agg = stageTotals.get(m.fromValue) ?? { total: 0, count: 0 };
      agg.total += m.createdAt.getTime() - prev.getTime();
      agg.count++;
      stageTotals.set(m.fromValue, agg);
    }
    lastMove.set(m.taskId, m.createdAt);
  }
  const slowest = [...stageTotals.entries()].map(([name, a]) => ({ name, avg: a.total / a.count })).sort((a, b) => b.avg - a.avg)[0];
  const totalCapacity = people.reduce((s, p) => s + p.capacityH, 0);
  const totalLoad = people.reduce((s, p) => s + p.loadH, 0);

  return {
    divisions: divisions.map((d) => ({ id: d.slug, label: d.name })),
    businesses: [...clientMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    people,
    projects: cProjects,
    tasks: cTasks,
    deals: deals
      .filter((d) => !["lost", "completed", "paid"].includes(d.stage))
      .map((d) => ({
        id: d.id,
        name: d.name,
        businessId: d.clientId ?? "",
        division: d.client?.division.slug ?? "",
        value: d.value,
        stage: d.stage,
        lastActivity: d.lastActivityAt.toISOString(),
        wonAwaitingConversion: d.stage === "won" && !d.convertedProjectId,
      })),
    invoices: cInvoices,
    extensions: extensions.map((e) => ({
      id: e.id,
      taskId: e.taskId,
      requestedBy: e.requestedById,
      extraDays: Math.max(1, Math.round((e.requestedDate.getTime() - e.task.dueDate.getTime()) / DAY)),
      reason: e.reason,
    })),
    trends: {
      onTimeThisWeek: onTimeRate(thisWeek),
      onTimeLastWeek: onTimeRate(lastWeek),
      slowestStage: slowest ? { name: slowest.name, avgDays: Math.round((slowest.avg / DAY) * 10) / 10 } : { name: "—", avgDays: 0 },
      utilization: totalCapacity ? Math.round((totalLoad / totalCapacity) * 100) : 0,
      billed: monthInvoices.reduce((s, i) => s + i.total, 0),
      collected: monthPayments.reduce((s, p) => s + p.amount, 0),
    },
  };
}

const ROLE_ORDER: Role[] = ["ceo", "lead", "finance", "sales", "member"];
