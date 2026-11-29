import { withUser, ok, body } from "@/lib/api";
import { createDeal, canManageDeals, type CreateDealInput } from "@/lib/deals";
import { ForbiddenError } from "@/lib/tasks";

export const POST = withUser(async (req, user) => {
  if (!canManageDeals(user)) throw new ForbiddenError("Only Sales, Leads or CEO/Ops can add deals.");
  const deal = await createDeal(user, await body<CreateDealInput>(req));
  return ok({ id: deal.id });
});
