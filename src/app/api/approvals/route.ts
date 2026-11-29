import { withUser, ok, body } from "@/lib/api";
import { decideApproval } from "@/lib/approvalActions";
import { ValidationError } from "@/lib/tasks";

// POST /api/approvals — { ids: string[], approve: boolean, reason?: string }
export const POST = withUser(async (req, user) => {
  const input = await body<{ ids?: string[]; approve?: boolean; reason?: string }>(req);
  const ids = Array.isArray(input.ids) ? input.ids.slice(0, 100) : [];
  if (!ids.length) throw new ValidationError("Nothing to decide.");
  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const id of ids) {
    try {
      await decideApproval(user, String(id), !!input.approve, input.reason);
      results.push({ id, ok: true });
    } catch (err) {
      if (ids.length === 1) throw err;
      results.push({ id, ok: false, error: (err as Error).message });
    }
  }
  return ok({ results });
});
