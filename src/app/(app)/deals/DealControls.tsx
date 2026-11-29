"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Option = { value: string; label: string };

async function send(url: string, method: string, payload: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  return res.ok ? { ok: true as const, data } : { ok: false as const, error: (data.error as string) ?? `Failed (${res.status}).` };
}

export function StageSelect({ dealId, stage, stages }: { dealId: string; stage: string; stages: Option[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col gap-1">
      <select
        aria-label="Stage"
        className="input h-8 py-0 text-xs"
        value={stage}
        disabled={busy}
        onChange={async (e) => {
          setBusy(true);
          setError(null);
          const r = await send(`/api/deals/${dealId}`, "PATCH", { stage: e.target.value });
          setBusy(false);
          if (!r.ok) setError(r.error);
          router.refresh();
        }}
      >
        {stages.map((s) => (
          <option key={s.value} value={s.value}>{s.label}</option>
        ))}
      </select>
      {error && <span className="text-xs text-rose-600">{error}</span>}
    </span>
  );
}

export function ConvertForm({
  dealId,
  needsDivision,
  templates,
  people,
  divisions,
  defaultTemplateId,
  defaultOwnerId,
}: {
  dealId: string;
  needsDivision: boolean;
  templates: Option[];
  people: Option[];
  divisions: Option[];
  defaultTemplateId?: string;
  defaultOwnerId: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const r = await send(`/api/deals/${dealId}/convert`, "POST", {
      templateId: f.get("templateId"),
      ownerId: f.get("ownerId"),
      divisionId: f.get("divisionId") || undefined,
    });
    setBusy(false);
    if (r.ok) router.push(`/projects/${r.data.projectId}`);
    else setError(r.error);
  }

  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-xs font-medium text-brand-600">Convert to project →</summary>
      <form onSubmit={submit} className="mt-2 grid gap-2">
        <select name="templateId" className="input h-8 py-0 text-xs" defaultValue={defaultTemplateId} required aria-label="Template">
          {templates.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <select name="ownerId" className="input h-8 py-0 text-xs" defaultValue={defaultOwnerId} required aria-label="Project manager">
          {people.map((p) => <option key={p.value} value={p.value}>PM: {p.label}</option>)}
        </select>
        {needsDivision && (
          <select name="divisionId" className="input h-8 py-0 text-xs" required aria-label="Division">
            {divisions.map((d) => <option key={d.value} value={d.value}>Division: {d.label}</option>)}
          </select>
        )}
        <button className="btn-primary h-8 text-xs" disabled={busy}>{busy ? "Converting…" : "Create project"}</button>
        {error && <p className="text-xs text-rose-600">{error}</p>}
      </form>
    </details>
  );
}

export function ArchiveDeal({ dealId }: { dealId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="text-[11px] text-slate-400 hover:text-rose-600"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await send(`/api/deals/${dealId}`, "PATCH", { archive: true });
        setBusy(false);
        router.refresh();
      }}
    >
      archive
    </button>
  );
}
