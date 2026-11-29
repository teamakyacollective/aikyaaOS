import { withUser, ok, body } from "@/lib/api";
import { moveDealStage, updateDeal, canManageDeals } from "@/lib/deals";
import { ForbiddenError } from "@/lib/tasks";

export const PATCH = withUser(async (req, user, params) => {
  if (!canManageDeals(user)) throw new ForbiddenError("Only Sales, Leads or CEO/Ops can edit deals.");
  const input = await body<{ stage?: string; value?: number; notes?: string; ownerId?: string; archive?: boolean }>(req);
  if (input.stage) await moveDealStage(user, params.id, input.stage);
  await updateDeal(user, params.id, input);
  return ok();
});
