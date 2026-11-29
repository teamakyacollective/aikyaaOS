import { withUser, ok, body } from "@/lib/api";
import { db } from "@/lib/db";
import { convertServiceDeal, convertBrandDeal, canManageDeals } from "@/lib/deals";
import { ForbiddenError, ValidationError } from "@/lib/tasks";

// Won service deal -> Client + Project; Signed brand deal -> fulfillment project.
export const POST = withUser(async (req, user, params) => {
  if (!canManageDeals(user)) throw new ForbiddenError("Only Sales, Leads or CEO/Ops can convert deals.");
  const input = await body<{ templateId?: string; ownerId?: string; divisionId?: string; projectName?: string; startDate?: string }>(req);
  if (!input.templateId) throw new ValidationError("Pick a project template.");
  if (!input.ownerId) throw new ValidationError("Pick the project manager.");
  const deal = await db.deal.findFirst({ where: { id: params.id, archivedAt: null } });
  if (!deal) throw new ValidationError("Deal not found.");
  const result =
    deal.kind === "service"
      ? await convertServiceDeal(user, {
          dealId: deal.id,
          templateId: input.templateId,
          ownerId: input.ownerId,
          divisionId: input.divisionId,
          projectName: input.projectName,
          startDate: input.startDate,
        })
      : await convertBrandDeal(user, deal.id, input.ownerId, input.templateId);
  return ok(result);
});
