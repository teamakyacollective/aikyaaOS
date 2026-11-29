import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { SectionTitle } from "@/components/ui";
import ChangePasswordForm from "./ChangePasswordForm";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Your account</h1>
        <p className="mt-1 text-sm text-slate-500">{user.name} · {user.email}</p>
      </div>
      <section className="space-y-3">
        <SectionTitle>Change password</SectionTitle>
        <ChangePasswordForm />
      </section>
    </div>
  );
}
