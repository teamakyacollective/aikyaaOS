import { withUser, ok, body } from "@/lib/api";
import { requestExtension } from "@/lib/tasks";
import { assertTaskAccess } from "@/lib/permissions";

export const POST = withUser(async (req, user, params) => {
  await assertTaskAccess(user, params.id);
  const input = await body<{ requestedDate: string; reason: string }>(req);
  await requestExtension(user, params.id, input.requestedDate, input.reason);
  return ok();
});
