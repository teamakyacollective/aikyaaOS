import { describe, it, expect, beforeAll } from "vitest";
import { hasDb, sessionUser } from "../helpers";
import { db } from "@/lib/db";
import { createDeal, moveDealStage, convertServiceDeal, updateDeal } from "@/lib/deals";
import type { SessionUser } from "@/lib/auth";

// Relies on the first-run setup (divisions, verticals, templates, admin),
// which tests/globalSetup.ts runs on the test database.
describe.skipIf(!hasDb)("deals", () => {
  let actor: SessionUser;
  let divisionId: string;
  let templateId: string;

  beforeAll(async () => {
    const admin = await db.user.findFirstOrThrow();
    actor = sessionUser({ id: admin.id, name: admin.name, isCeo: true });
    divisionId = (await db.division.findFirstOrThrow()).id;
    templateId = (await db.projectTemplate.findFirstOrThrow({ where: { key: { not: "brand-deal-fulfillment" } } })).id;
  });

  it("validates input", async () => {
    await expect(createDeal(actor, { kind: "other", name: "x" })).rejects.toThrow(/service or brand/);
    await expect(createDeal(actor, { kind: "service", name: "" })).rejects.toThrow(/name/);
    await expect(createDeal(actor, { kind: "service", name: "No prospect" })).rejects.toThrow(/prospect/);
    await expect(createDeal(actor, { kind: "brand", name: "No brand" })).rejects.toThrow(/brand/);
    await expect(createDeal(actor, { kind: "service", name: "Bad", prospectName: "A", stage: "signed" })).rejects.toThrow(/Invalid stage/);
  });

  it("runs a service deal from lead to a converted client + project", async () => {
    const deal = await createDeal(actor, { kind: "service", name: "Website rebuild", prospectName: "Acme Co", value: 12000 });
    expect(deal.stage).toBe("lead");

    await moveDealStage(actor, deal.id, "proposal");
    await updateDeal(actor, deal.id, { value: 15000 });
    await moveDealStage(actor, deal.id, "won");

    const { projectId, clientId } = await convertServiceDeal(actor, {
      dealId: deal.id, templateId, ownerId: actor.id, divisionId,
    });
    const project = await db.project.findUniqueOrThrow({ where: { id: projectId }, include: { client: true } });
    expect(project.clientId).toBe(clientId);
    expect(project.client.name).toBe("Acme Co");
    expect(project.value).toBe(15000);

    const after = await db.deal.findUniqueOrThrow({ where: { id: deal.id } });
    expect(after.convertedProjectId).toBe(projectId);
    await expect(
      convertServiceDeal(actor, { dealId: deal.id, templateId, ownerId: actor.id, divisionId }),
    ).rejects.toThrow(/already converted/);

    const actions = (await db.activityLog.findMany({ where: { entityType: "deal", entityId: deal.id } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["created", "stage_moved", "updated", "converted"]));
  });

  it("archives instead of deleting", async () => {
    const deal = await createDeal(actor, { kind: "service", name: "To archive", prospectName: "Gone Ltd" });
    await updateDeal(actor, deal.id, { archive: true });
    const row = await db.deal.findUniqueOrThrow({ where: { id: deal.id } });
    expect(row.archivedAt).not.toBeNull();
  });
});
