import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { SERVICE_DEAL_STAGES, BRAND_DEAL_STAGES, DEAL_STAGE_LABELS, STALE_DEAL_DAYS } from "@/lib/constants";
import { canManageDeals, isStale } from "@/lib/deals";
import { moneyCompact, fmtDate } from "@/lib/format";
import { EmptyState } from "@/components/ui";
import QuickForm from "@/components/QuickForm";
import { StageSelect, ConvertForm, ArchiveDeal } from "./DealControls";

export const dynamic = "force-dynamic";

// CRM: two pipelines. Service deals (prospects -> Won -> Client + Project) and
// brand deals (partnerships on an internal brand -> Signed -> fulfillment project).
export default async function DealsPage({ searchParams }: { searchParams: Promise<{ pipeline?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!canManageDeals(user)) redirect("/my-work");
  const { pipeline: raw } = await searchParams;
  const pipeline = raw === "brand" ? "brand" : "service";
  const stages: readonly string[] = pipeline === "service" ? SERVICE_DEAL_STAGES : BRAND_DEAL_STAGES;
  const convertStage = pipeline === "service" ? "won" : "signed";

  const [deals, clients, people, templates, divisions] = await Promise.all([
    db.deal.findMany({
      where: { kind: pipeline, archivedAt: null },
      include: { client: true, owner: true },
      orderBy: { lastActivityAt: "desc" },
    }),
    db.client.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" } }),
    db.projectTemplate.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" } }),
    db.division.findMany({ where: { archivedAt: null }, orderBy: { sortOrder: "asc" } }),
  ]);

  const now = new Date();
  const open = deals.filter((d) => !["lost", "completed", "paid"].includes(d.stage));
  const pipelineValue = open.reduce((s, d) => s + d.value, 0);
  const staleCount = deals.filter((d) => isStale(d, now)).length;
  const stageOptions = stages.map((s) => ({ value: s, label: DEAL_STAGE_LABELS[s] ?? s }));
  const templateOptions = templates.map((t) => ({ value: t.id, label: t.name }));
  const peopleOptions = people.map((p) => ({ value: p.id, label: p.name }));
  const divisionOptions = divisions.map((d) => ({ value: d.id, label: d.name }));
  const brandTemplate = templates.find((t) => t.key === "brand-deal-fulfillment")?.id;
  const brandClients = clients.filter((c) => c.kind === "internal");

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Deals</h1>
          <p className="text-sm text-slate-500">
            {open.length} open · {moneyCompact(pipelineValue)} in pipeline
            {staleCount > 0 && <> · <span className="text-amber-600">{staleCount} stale (no activity in {STALE_DEAL_DAYS}+ days)</span></>}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/deals" className={pipeline === "service" ? "btn-primary" : "btn-ghost"}>Service pipeline</Link>
          <Link href="/deals?pipeline=brand" className={pipeline === "brand" ? "btn-primary" : "btn-ghost"}>Brand pipeline</Link>
        </div>
      </header>

      <QuickForm
        title={pipeline === "service" ? "+ New service deal" : "+ New brand deal"}
        endpoint="/api/deals"
        submitLabel="Add deal"
        extra={{ kind: pipeline }}
        fields={[
          { name: "name", label: "Deal name", required: true, placeholder: pipeline === "service" ? "Website rebuild" : "Q3 creator partnership" },
          pipeline === "service"
            ? { name: "prospectName", label: "Prospect company (if not an existing business)" }
            : { name: "clientId", label: "Brand", type: "select", required: true, options: brandClients.map((c) => ({ value: c.id, label: c.name })) },
          ...(pipeline === "service"
            ? [{ name: "clientId", label: "…or existing business", type: "select" as const, options: clients.map((c) => ({ value: c.id, label: c.name })) }]
            : []),
          { name: "value", label: "Value", type: "number", min: 0, defaultValue: 0 },
          { name: "contactName", label: "Contact name" },
          { name: "contactEmail", label: "Contact email", type: "email" },
          { name: "ownerId", label: "Owner", type: "select", required: true, defaultValue: user.id, options: peopleOptions },
          { name: "notes", label: "Notes / scope", type: "textarea" },
        ]}
      />

      {deals.length === 0 ? (
        <EmptyState title="No deals in this pipeline yet." hint="Add your first one above." />
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-2">
          {stages.map((stage) => {
            const column = deals.filter((d) => d.stage === stage);
            const total = column.reduce((s, d) => s + d.value, 0);
            return (
              <section key={stage} className="w-64 shrink-0">
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{DEAL_STAGE_LABELS[stage] ?? stage}</h2>
                  <span className="text-xs text-slate-400">{column.length} · {moneyCompact(total)}</span>
                </div>
                <div className="space-y-2">
                  {column.map((d) => (
                    <article key={d.id} className="card space-y-2 p-3">
                      <div>
                        <p className="text-sm font-semibold leading-snug">{d.name}</p>
                        <p className="text-xs text-slate-500">
                          {d.client ? <Link href={`/clients/${d.client.slug}`} className="hover:underline">{d.client.name}</Link> : d.prospectName}
                          {d.value > 0 && ` · ${moneyCompact(d.value)}`}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {d.owner.name} · last activity {fmtDate(d.lastActivityAt)}
                          {isStale(d, now) && <span className="ml-1 rounded bg-amber-100 px-1 text-amber-700">stale</span>}
                        </p>
                      </div>
                      <StageSelect dealId={d.id} stage={d.stage} stages={stageOptions} />
                      {d.convertedProjectId ? (
                        <Link href={`/projects/${d.convertedProjectId}`} className="block text-xs text-emerald-700 hover:underline">Converted → view project</Link>
                      ) : (
                        d.stage === convertStage && (
                          <ConvertForm
                            dealId={d.id}
                            needsDivision={!d.clientId}
                            templates={templateOptions}
                            people={peopleOptions}
                            divisions={divisionOptions}
                            defaultTemplateId={pipeline === "brand" ? brandTemplate : undefined}
                            defaultOwnerId={d.ownerId}
                          />
                        )
                      )}
                      <div className="text-right"><ArchiveDeal dealId={d.id} /></div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
