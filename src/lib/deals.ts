import { db } from "./db";
import { logActivity } from "./activity";
import { createProject } from "./projects";
import { ValidationError } from "./tasks";
import { SERVICE_DEAL_STAGES, BRAND_DEAL_STAGES, STALE_DEAL_DAYS } from "./constants";
import type { SessionUser } from "./auth";

// CRM: two pipelines. Won service deals convert one-click into
// Client + Project from a template; Signed brand deals auto-create a
// fulfillment project. Nothing re-typed.

export async function moveDealStage(actor: SessionUser, dealId: string, stage: string) {
  const deal = await db.deal.findFirst({ where: { id: dealId, archivedAt: null } });
  if (!deal) throw new ValidationError("Deal not found.");
  const allowed = deal.kind === "service" ? SERVICE_DEAL_STAGES : BRAND_DEAL_STAGES;
  if (!allowed.includes(stage as never)) throw new ValidationError(`Invalid stage "${stage}" for a ${deal.kind} deal.`);
  if (stage === deal.stage) return deal;

  const updated = await db.deal.update({
    where: { id: dealId },
    data: { stage, lastActivityAt: new Date() },
  });
  await logActivity({
    actorId: actor.id,
    actorName: actor.name,
    entityType: "deal",
    entityId: dealId,
    action: "stage_moved",
    fromValue: deal.stage,
    toValue: stage,
    clientId: deal.clientId,
  });
  return updated;
}

export interface ConvertServiceDealInput {
  dealId: string;
  templateId: string;
  projectName?: string;
  ownerId: string; // PM for the new project
  divisionId?: string; // required when the deal has no client yet
  startDate?: string;
}

// Service deal Won -> Client (created if prospect) + Project from template,
// carrying value, contact, scope notes (spec journey #2).
export async function convertServiceDeal(actor: SessionUser, input: ConvertServiceDealInput) {
  const deal = await db.deal.findFirst({ where: { id: input.dealId, archivedAt: null } });
  if (!deal) throw new ValidationError("Deal not found.");
  if (deal.kind !== "service") throw new ValidationError("Only service deals convert this way.");
  if (deal.convertedProjectId) throw new ValidationError("Deal already converted.");

  let clientId = deal.clientId;
  if (!clientId) {
    if (!input.divisionId) throw new ValidationError("Pick a division for the new client.");
    const name = deal.prospectName || deal.name;
    const client = await db.client.create({
      data: {
        divisionId: input.divisionId,
        name,
        slug: await uniqueSlug(name),
        kind: "external",
        contactName: deal.contactName,
        contactEmail: deal.contactEmail,
        notes: deal.notes,
      },
    });
    await db.brandKit.create({ data: { clientId: client.id } });
    clientId = client.id;
    await logActivity({
      actorId: actor.id,
      actorName: actor.name,
      entityType: "client",
      entityId: client.id,
      action: "created",
      toValue: client.name,
      meta: { fromDeal: deal.id },
      clientId: client.id,
    });
  }

  const project = await createProject(actor, {
    name: input.projectName || deal.name,
    clientId,
    ownerId: input.ownerId,
    value: deal.value,
    templateId: input.templateId,
    startDate: input.startDate,
    notes: deal.notes || undefined,
    defaultAssigneeId: input.ownerId,
  });

  await db.deal.update({
    where: { id: deal.id },
    data: { stage: "won", clientId, convertedProjectId: project.id, lastActivityAt: new Date() },
  });
  await logActivity({
    actorId: actor.id,
    actorName: actor.name,
    entityType: "deal",
    entityId: deal.id,
    action: "converted",
    toValue: project.name,
    meta: { projectId: project.id, clientId },
    clientId,
    projectId: project.id,
  });
  return { projectId: project.id, clientId };
}

// Brand deal Signed -> fulfillment project on the internal client (spec journey #7).
export async function convertBrandDeal(actor: SessionUser, dealId: string, ownerId: string, templateId: string) {
  const deal = await db.deal.findFirst({ where: { id: dealId, archivedAt: null } });
  if (!deal) throw new ValidationError("Deal not found.");
  if (deal.kind !== "brand") throw new ValidationError("Not a brand deal.");
  if (!deal.clientId) throw new ValidationError("Brand deals must be attached to an internal brand/client.");
  if (deal.convertedProjectId) throw new ValidationError("Deal already converted.");

  const project = await createProject(actor, {
    name: `${deal.name} — fulfillment`,
    clientId: deal.clientId,
    ownerId,
    value: deal.value,
    templateId,
    notes: deal.notes || undefined,
    defaultAssigneeId: ownerId,
  });
  await db.deal.update({
    where: { id: dealId },
    data: { stage: "signed", convertedProjectId: project.id, lastActivityAt: new Date() },
  });
  await logActivity({
    actorId: actor.id,
    actorName: actor.name,
    entityType: "deal",
    entityId: dealId,
    action: "converted",
    toValue: project.name,
    meta: { projectId: project.id },
    clientId: deal.clientId,
    projectId: project.id,
  });
  return { projectId: project.id };
}

async function uniqueSlug(name: string): Promise<string> {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "client";
  let slug = base;
  let n = 1;
  while (await db.client.findUnique({ where: { slug } })) {
    slug = `${base}-${++n}`;
  }
  return slug;
}

export { uniqueSlug };

// ---------------------------------------------------------------------------
// Create / update (used by /api/deals)
// ---------------------------------------------------------------------------

export function canManageDeals(user: SessionUser) {
  return user.isCeo || user.isSales || user.isLead;
}

export interface CreateDealInput {
  kind: string;
  name: string;
  clientId?: string;
  prospectName?: string;
  contactName?: string;
  contactEmail?: string;
  stage?: string;
  value?: number;
  ownerId?: string;
  notes?: string;
}

export async function createDeal(actor: SessionUser, input: CreateDealInput) {
  const kind = input.kind === "brand" ? "brand" : input.kind === "service" ? "service" : null;
  if (!kind) throw new ValidationError("Deal type must be service or brand.");
  const name = input.name?.trim();
  if (!name) throw new ValidationError("Give the deal a name.");
  const stages: readonly string[] = kind === "service" ? SERVICE_DEAL_STAGES : BRAND_DEAL_STAGES;
  const stage = input.stage || stages[0];
  if (!stages.includes(stage)) throw new ValidationError(`Invalid stage "${stage}" for a ${kind} deal.`);
  if (kind === "brand" && !input.clientId) throw new ValidationError("Brand deals must be attached to a brand/business.");
  if (!input.clientId && !input.prospectName?.trim()) throw new ValidationError("Pick a business or enter the prospect's company name.");
  if (input.clientId && !(await db.client.findFirst({ where: { id: input.clientId, archivedAt: null } }))) {
    throw new ValidationError("Business not found.");
  }
  const value = Math.max(0, Math.round(Number(input.value) || 0));
  const ownerId = input.ownerId || actor.id;
  if (!(await db.user.findFirst({ where: { id: ownerId, archivedAt: null } }))) throw new ValidationError("Owner not found.");

  const deal = await db.deal.create({
    data: {
      kind,
      name,
      stage,
      value,
      ownerId,
      clientId: input.clientId || null,
      prospectName: input.clientId ? null : input.prospectName!.trim(),
      contactName: input.contactName?.trim() || null,
      contactEmail: input.contactEmail?.trim() || null,
      notes: input.notes?.trim() || null,
    },
  });
  await logActivity({
    actorId: actor.id,
    actorName: actor.name,
    entityType: "deal",
    entityId: deal.id,
    action: "created",
    toValue: deal.name,
    meta: { kind, stage, value },
    clientId: deal.clientId,
  });
  return deal;
}

export async function updateDeal(
  actor: SessionUser,
  dealId: string,
  input: { value?: number; notes?: string; ownerId?: string; archive?: boolean },
) {
  const deal = await db.deal.findFirst({ where: { id: dealId, archivedAt: null } });
  if (!deal) throw new ValidationError("Deal not found.");
  const data: Record<string, unknown> = {};
  if (input.value !== undefined) data.value = Math.max(0, Math.round(Number(input.value) || 0));
  if (input.notes !== undefined) data.notes = input.notes.trim() || null;
  if (input.ownerId) data.ownerId = input.ownerId;
  if (input.archive) data.archivedAt = new Date();
  if (!Object.keys(data).length) return deal;
  data.lastActivityAt = new Date();
  const updated = await db.deal.update({ where: { id: dealId }, data });
  await logActivity({
    actorId: actor.id,
    actorName: actor.name,
    entityType: "deal",
    entityId: dealId,
    action: input.archive ? "archived" : "updated",
    meta: { fields: Object.keys(data).filter((k) => k !== "lastActivityAt") },
    clientId: deal.clientId,
  });
  return updated;
}

export function isStale(deal: { lastActivityAt: Date; stage: string }, now = new Date(), days = STALE_DEAL_DAYS) {
  const closed = ["won", "lost", "completed", "paid"].includes(deal.stage);
  return !closed && now.getTime() - deal.lastActivityAt.getTime() > days * 24 * 3600 * 1000;
}
