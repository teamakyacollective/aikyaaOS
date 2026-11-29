import { describe, it, expect, beforeAll } from "vitest";
import { hasDb, sessionUser } from "../helpers";
import { db } from "@/lib/db";
import { hashPassword, type SessionUser } from "@/lib/auth";
import { createProject } from "@/lib/projects";
import { moveTaskStage, requestExtension } from "@/lib/tasks";
import { loadPendingApprovals, loadRequested, loadHistory, REVIEW_STAGE } from "@/lib/approvalsServer";
import { decideApproval } from "@/lib/approvalActions";
import { loadCommandData } from "@/lib/commandServer";
import { loadMyWork } from "@/lib/myWorkServer";
import { loadOrg } from "@/lib/teamServer";
import { assertTaskAccess } from "@/lib/permissions";

// Command Center, My Work, Approvals and Team read live data. These tests
// build a small project and check each screen's loader and actions.
describe.skipIf(!hasDb)("live screens", () => {
  let ceo: SessionUser;
  let member: SessionUser;
  let outsider: SessionUser;
  let projectId: string;
  let reviewTaskId: string;

  beforeAll(async () => {
    const admin = await db.user.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
    ceo = sessionUser({ id: admin.id, name: admin.name, isCeo: true, roles: [{ role: "ceo", scopeType: "company", scopeId: "x" }] });
    const stamp = Date.now();
    const m = await db.user.create({ data: { name: "Mia Member", email: `mia-${stamp}@example.com`, passwordHash: await hashPassword("member-password") } });
    const o = await db.user.create({ data: { name: "Otto Outsider", email: `otto-${stamp}@example.com`, passwordHash: await hashPassword("member-password") } });
    member = sessionUser({ id: m.id, name: m.name, roles: [{ role: "member", scopeType: "company", scopeId: "x" }] });
    outsider = sessionUser({ id: o.id, name: o.name, roles: [{ role: "member", scopeType: "company", scopeId: "x" }] });

    const division = await db.division.findFirstOrThrow();
    const client = await db.client.create({ data: { divisionId: division.id, name: `Live Co ${stamp}`, slug: `live-co-${stamp}`, kind: "external" } });
    const template = await db.projectTemplate.findFirstOrThrow({ where: { key: "funnel-build" } });
    const project = await createProject(ceo, {
      name: "Live screens project", clientId: client.id, ownerId: ceo.id, templateId: template.id,
      defaultAssigneeId: member.id, startDate: new Date(Date.now() - 10 * 86400_000),
    });
    projectId = project.id;

    // Put one of the member's tasks into a review stage.
    const tasks = await db.task.findMany({ where: { projectId }, include: { vertical: { include: { stages: true } } } });
    const withReview = tasks.find((t) => t.vertical.stages.some((s) => REVIEW_STAGE.test(s.name)))!;
    const reviewStage = withReview.vertical.stages.find((s) => REVIEW_STAGE.test(s.name))!;
    await moveTaskStage(member, withReview.id, reviewStage.id);
    reviewTaskId = withReview.id;
  });

  it("My Work shows the member's open tasks with their pipelines", async () => {
    const data = await loadMyWork(member);
    expect(data.tasks.length).toBeGreaterThan(0);
    expect(data.tasks.every((t) => data.pipelines[t.verticalId]?.length)).toBe(true);
    expect(data.me.fullName).toBe("Mia Member");
  });

  it("Command Center includes the project, its tasks and people load", async () => {
    const data = await loadCommandData(ceo);
    expect(data.projects.some((p) => p.id === projectId)).toBe(true);
    expect(data.tasks.some((t) => t.projectId === projectId && t.assigneeId === member.id)).toBe(true);
    expect(data.people.find((p) => p.id === member.id)).toBeTruthy();
    expect(data.divisions.length).toBeGreaterThan(0);
  });

  it("Approvals: stage review shows for the PM and in the member's requested list", async () => {
    const pending = await loadPendingApprovals(ceo);
    expect(pending.some((a) => a.id === `stage:${reviewTaskId}`)).toBe(true);
    const requested = await loadRequested(member);
    expect(requested.some((r) => r.id === `stage:${reviewTaskId}` && r.approver.id === ceo.id)).toBe(true);
    expect(await loadPendingApprovals(outsider)).toEqual([]);
  });

  it("Approvals: rejecting needs a reason and sends the task back a stage", async () => {
    await expect(decideApproval(ceo, `stage:${reviewTaskId}`, false)).rejects.toThrow(/reason/);
    const before = await db.task.findUniqueOrThrow({ where: { id: reviewTaskId }, include: { stage: true } });
    await decideApproval(ceo, `stage:${reviewTaskId}`, false, "Needs another pass");
    const after = await db.task.findUniqueOrThrow({ where: { id: reviewTaskId }, include: { stage: true } });
    expect(after.stage.sortOrder).toBe(before.stage.sortOrder - 1);
    const comments = await db.comment.findMany({ where: { entityType: "task", entityId: reviewTaskId } });
    expect(comments.some((c) => c.body.includes("Needs another pass"))).toBe(true);
  });

  it("Approvals: approving an extension moves the deadline and lands in history", async () => {
    const task = await db.task.findFirstOrThrow({ where: { projectId, assigneeId: member.id, completedAt: null } });
    const newDate = new Date(task.dueDate.getTime() + 3 * 86400_000);
    const req = await requestExtension(member, task.id, newDate, "Client assets late");
    await expect(decideApproval(outsider, `extension:${req.id}`, true)).rejects.toThrow();
    await decideApproval(ceo, `extension:${req.id}`, true);
    expect((await db.task.findUniqueOrThrow({ where: { id: task.id } })).dueDate.getTime()).toBe(newDate.getTime());
    const history = await loadHistory(ceo);
    expect(history.some((h) => h.kind === "extension" && h.action === "approved")).toBe(true);
  });

  it("Team shows the project with its PM", async () => {
    const org = await loadOrg();
    const project = org.divisions.flatMap((d) => d.clients).flatMap((c) => c.projects).find((p) => p.id === projectId)!;
    expect(project.groups.find((g) => g.role === "Project Manager")?.personIds).toContain(ceo.id);
  });

  it("task APIs are limited to people who can see the project", async () => {
    await expect(assertTaskAccess(member, reviewTaskId)).resolves.toBeTruthy();
    await expect(assertTaskAccess(outsider, reviewTaskId)).rejects.toThrow(/access/);
  });
});
