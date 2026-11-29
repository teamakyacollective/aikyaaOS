import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import TeamStructure from "@/components/team/TeamStructure";
import { loadOrg } from "@/lib/teamServer";

export const metadata: Metadata = { title: "Team Structure" };
export const dynamic = "force-dynamic";

// Interactive org tree across every division, loaded from the database.
// Edits go through /api/team (structure: leads/CEO; project teams: also the PM).
export default async function TeamPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return <TeamStructure org={await loadOrg()} canEdit={user.isCeo || user.isLead} />;
}
