import { withUser, ok, body } from "@/lib/api";
import { db } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { createProject, archiveProject } from "@/lib/projects";
import { uniqueSlug } from "@/lib/deals";
import { canManageProject } from "@/lib/permissions";
import { ForbiddenError, ValidationError } from "@/lib/tasks";
import type { SessionUser } from "@/lib/auth";

// Team screen edits. Each op maps to the real records:
//   addClient / editClient / archiveClient  → Client
//   addProject / editProject / archiveProject → Project (+ ProjectMember team)
//   addPlacement / removePlacement → ProjectMember (role on a project)
//   editPerson → User name / title / country
// Structure edits are for leads and CEO/Ops; placements also for the project's PM.

type Op =
  | { op: "addClient"; divisionId: string; name: string; kind: string }
  | { op: "editClient"; clientId: string; name?: string; kind?: string }
  | { op: "archiveClient"; clientId: string; archived: boolean }
  | { op: "addProject"; clientId: string; name: string; type?: string; team?: { personId: string; role: string }[] }
  | { op: "editProject"; projectId: string; name?: string; type?: string }
  | { op: "archiveProject"; projectId: string; archived: boolean }
  | { op: "addPlacement"; projectId: string; userId: string; role: string }
  | { op: "removePlacement"; projectId: string; userId: string; role: string }
  | { op: "editPerson"; userId: string; name?: string; title?: string; country?: string };

const KINDS = ["client", "brand", "product", "program"];

function requireStructureEditor(user: SessionUser) {
  if (!user.isCeo && !user.isLead) throw new ForbiddenError("Only leads and CEO/Ops can change the team structure.");
}

async function requireProjectEditor(user: SessionUser, projectId: string) {
  if (!(await canManageProject(user, projectId))) throw new ForbiddenError("Only the PM, a lead in scope, or CEO can change this project's team.");
}

function cleanRole(role: string) {
  const r = role?.trim();
  if (!r) throw new ValidationError("Pick a role.");
  if (r.length > 60) throw new ValidationError("Role name is too long.");
  return r;
}

export const POST = withUser(async (req, user) => {
  const input = await body<Op>(req);
  const log = (entityType: string, entityId: string, action: string, extra: Record<string, unknown> = {}) =>
    logActivity({ actorId: user.id, actorName: user.name, entityType, entityId, action, ...extra });

  switch (input.op) {
    case "addClient": {
      requireStructureEditor(user);
      const name = input.name?.trim();
      if (!name) throw new ValidationError("Name is required.");
      const division = await db.division.findFirst({ where: { slug: input.divisionId, archivedAt: null } });
      if (!division) throw new ValidationError("Division not found.");
      const category = KINDS.includes(input.kind) ? input.kind : "client";
      const client = await db.client.create({
        data: { divisionId: division.id, name, slug: await uniqueSlug(name), kind: category === "client" ? "external" : "internal", category },
      });
      await db.brandKit.create({ data: { clientId: client.id } });
      await log("client", client.id, "created", { toValue: name, clientId: client.id });
      return ok({ id: client.id });
    }
    case "editClient": {
      requireStructureEditor(user);
      const data: Record<string, unknown> = {};
      if (input.name !== undefined) {
        if (!input.name.trim()) throw new ValidationError("Name is required.");
        data.name = input.name.trim();
      }
      if (input.kind && KINDS.includes(input.kind)) {
        data.category = input.kind;
        data.kind = input.kind === "client" ? "external" : "internal";
      }
      await db.client.update({ where: { id: input.clientId }, data });
      await log("client", input.clientId, "updated", { meta: { fields: Object.keys(data) }, clientId: input.clientId });
      return ok();
    }
    case "archiveClient": {
      requireStructureEditor(user);
      await db.client.update({ where: { id: input.clientId }, data: { archivedAt: input.archived ? new Date() : null } });
      await log("client", input.clientId, input.archived ? "archived" : "restored", { clientId: input.clientId });
      return ok();
    }
    case "addProject": {
      requireStructureEditor(user);
      const team = (input.team ?? []).filter((t) => t.personId && t.role);
      const pm = team.find((t) => t.role === "Project Manager")?.personId ?? user.id;
      const project = await createProject(user, { name: input.name, clientId: input.clientId, ownerId: pm, defaultAssigneeId: pm });
      if (input.type?.trim()) await db.project.update({ where: { id: project.id }, data: { type: input.type.trim() } });
      const seats = team.filter((t) => !(t.role === "Project Manager" && t.personId === pm));
      if (seats.length) {
        await db.projectMember.createMany({
          data: seats.map((t) => ({ projectId: project.id, userId: t.personId, role: cleanRole(t.role) })),
          skipDuplicates: true,
        });
      }
      return ok({ id: project.id });
    }
    case "editProject": {
      await requireProjectEditor(user, input.projectId);
      const data: Record<string, unknown> = {};
      if (input.name !== undefined) {
        if (!input.name.trim()) throw new ValidationError("Name is required.");
        data.name = input.name.trim();
      }
      if (input.type !== undefined) data.type = input.type.trim() || null;
      const project = await db.project.update({ where: { id: input.projectId }, data });
      await log("project", project.id, "updated", { meta: { fields: Object.keys(data) }, projectId: project.id, clientId: project.clientId });
      return ok();
    }
    case "archiveProject": {
      await requireProjectEditor(user, input.projectId);
      if (input.archived) {
        await archiveProject(user, input.projectId);
      } else {
        const project = await db.project.update({ where: { id: input.projectId }, data: { archivedAt: null, status: "active" } });
        await log("project", project.id, "restored", { projectId: project.id, clientId: project.clientId });
      }
      return ok();
    }
    case "addPlacement": {
      await requireProjectEditor(user, input.projectId);
      const role = cleanRole(input.role);
      const person = await db.user.findFirst({ where: { id: input.userId, archivedAt: null } });
      if (!person) throw new ValidationError("Person not found.");
      if (role === "Project Manager") {
        // One PM per project: assigning a new PM moves ownership.
        const project = await db.project.findUniqueOrThrow({ where: { id: input.projectId } });
        if (project.ownerId !== person.id) {
          await db.project.update({ where: { id: project.id }, data: { ownerId: person.id } });
          await log("project", project.id, "pm_changed", { toValue: person.name, projectId: project.id, clientId: project.clientId });
        }
        return ok();
      }
      await db.projectMember.upsert({
        where: { projectId_userId_role: { projectId: input.projectId, userId: person.id, role } },
        create: { projectId: input.projectId, userId: person.id, role },
        update: {},
      });
      await log("project", input.projectId, "member_added", { toValue: `${person.name} · ${role}`, projectId: input.projectId });
      return ok();
    }
    case "removePlacement": {
      await requireProjectEditor(user, input.projectId);
      if (input.role === "Project Manager") {
        throw new ValidationError("Every project needs a PM. Assign a different Project Manager instead.");
      }
      await db.projectMember.deleteMany({ where: { projectId: input.projectId, userId: input.userId, role: input.role } });
      await log("project", input.projectId, "member_removed", { toValue: input.role, meta: { userId: input.userId }, projectId: input.projectId });
      return ok();
    }
    case "editPerson": {
      if (!user.isCeo && user.id !== input.userId) throw new ForbiddenError("Only CEO/Ops can edit other people's profiles.");
      const data: Record<string, unknown> = {};
      if (input.name !== undefined) {
        if (!input.name.trim()) throw new ValidationError("Name is required.");
        data.name = input.name.trim();
      }
      if (input.title !== undefined) data.title = input.title.trim() || null;
      if (input.country !== undefined) data.country = input.country.trim() || null;
      await db.user.update({ where: { id: input.userId }, data });
      await log("user", input.userId, "updated", { meta: { fields: Object.keys(data) } });
      return ok();
    }
    default:
      throw new ValidationError("Unknown team operation.");
  }
});
