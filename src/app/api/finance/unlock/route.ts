import { withUser, ok, body, RateLimitError } from "@/lib/api";
import { checkFinancePassword, grantFinanceAccess } from "@/lib/financeGate";
import { ForbiddenError } from "@/lib/tasks";
import { tooManyAttempts, recordFailedAttempt } from "@/lib/rateLimit";

export const POST = withUser(async (req, user) => {
  if (!user.isCeo && !user.isFinance) {
    throw new ForbiddenError("Only Finance or CEO/Ops can access the money section.");
  }
  const key = `finance:${user.id}`;
  if (await tooManyAttempts([key])) {
    throw new RateLimitError("Too many wrong attempts. Try again in 15 minutes.");
  }
  const input = await body<{ password: string }>(req);
  if (!checkFinancePassword(String(input.password ?? ""))) {
    await recordFailedAttempt([key]);
    throw new ForbiddenError("Wrong password.");
  }
  await grantFinanceAccess(user.id);
  return ok();
});
