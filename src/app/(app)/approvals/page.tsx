import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import Approvals from "@/components/approvals/Approvals";
import { loadPendingApprovals, loadRequested, loadHistory } from "@/lib/approvalsServer";

export const metadata: Metadata = { title: "Approvals" };
export const dynamic = "force-dynamic";

// Approvals — one inbox for every decision waiting on you: stage reviews,
// extension requests, ticket triage. Each is derived from a real item; acting
// performs the workflow action and logs it (src/lib/approvalActions.ts).
export default async function ApprovalsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const [pending, requested, history] = await Promise.all([
    loadPendingApprovals(user),
    loadRequested(user),
    loadHistory(user),
  ]);
  return <Approvals data={{ pending, requested, history }} me={user.name} />;
}
