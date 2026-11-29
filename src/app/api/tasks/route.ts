import { withUser, ok, body } from "@/lib/api";
import { createTask, type CreateTaskInput } from "@/lib/tasks";
import { assertProjectAccess } from "@/lib/permissions";

export const POST = withUser(async (req, user) => {
  const input = await body<CreateTaskInput>(req);
  await assertProjectAccess(user, input.projectId);
  const task = await createTask(user, input);
  return ok({ id: task.id });
});
