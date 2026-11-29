"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BRAND } from "@/lib/brand";
import {
  ACCENT, COUNTRY_FLAGS, DEFAULT_ROLES, allClients, allProjects, allRoles,
  orderedGroups, personPlacements, projectPeopleIds, roleAccent,
  type Client, type Org, type Person, type Project,
} from "@/lib/teamData";

type TeamOp = Record<string, unknown> & { op: string };

/* ---------- ids, slugs & routing ---------- */
const gid = (projId: string, role: string) => `g:${projId}:${role}`;

type Route =
  | { level: "overview" }
  | { level: "division"; divisionId: string }
  | { level: "client"; clientId: string }
  | { level: "project"; clientId: string; projectId: string };

function parseHash(): Route {
  if (typeof window === "undefined") return { level: "overview" };
  const parts = (window.location.hash || "").replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "division" && parts[1]) return { level: "division", divisionId: parts[1] };
  if (parts[0] === "client" && parts[1]) {
    if (parts[2] === "project" && parts[3]) return { level: "project", clientId: parts[1], projectId: parts[3] };
    return { level: "client", clientId: parts[1] };
  }
  return { level: "overview" };
}

const AVA_BG = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#a855f7", "#ec4899", "#14b8a6"];
function avaColor(person: { id: string; color?: string }) { if (person.color) return person.color; let h = 0; for (const ch of person.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return AVA_BG[h % AVA_BG.length]; }
function inits(name: string) { return name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase(); }

/* ---------- avatar with graceful photo fallback ---------- */
function Photo({ person, size = 56, ring }: { person: Person; size?: number; ring?: string }) {
  return (
    <div className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-4 ${ring ?? "ring-white"}`}
      style={{ width: size, height: size, backgroundColor: avaColor(person), fontSize: size * 0.34 }} aria-label={person.name}>{inits(person.name)}</div>
  );
}
function MiniAvatars({ people }: { people: Person[] }) {
  const shown = people.slice(0, 5); const extra = people.length - shown.length;
  return (
    <div className="flex items-center">
      {shown.map((p, i) => <span key={p.id} style={{ marginLeft: i ? -8 : 0 }}><Photo person={p} size={26} ring="ring-white" /></span>)}
      {extra > 0 && <span style={{ marginLeft: -8 }} className="flex h-[26px] min-w-[26px] items-center justify-center rounded-full bg-slate-200 px-1 text-[10px] font-semibold text-slate-600 ring-4 ring-white">+{extra}</span>}
    </div>
  );
}

/* ---------- small UI atoms ---------- */
function Toggle({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className="ml-1 inline-flex items-center rounded-md px-1.5 py-0.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800" aria-label={open ? "Collapse" : "Expand"}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform duration-200 ${open ? "rotate-90" : ""}`}><polyline points="9 6 15 12 9 18" /></svg>
    </button>
  );
}
function CountBadge({ n }: { n: number }) {
  return <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-slate-200 px-1.5 text-[11px] font-medium tabular-nums text-slate-600">{n}</span>;
}
function AddBtn({ onClick, label = "Add person" }: { onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
      {label}
    </button>
  );
}

/* ================================================================= */
type ModalState =
  | { type: "add"; projectId?: string; role?: string; divisionId?: string }
  | { type: "edit"; personId: string }
  | { type: "reassign"; personId: string; from: { projectId: string; role: string } }
  | { type: "remove"; personId: string; projectId: string; role: string; projectName: string }
  | { type: "addProject"; clientId?: string }
  | { type: "addClient"; divisionId: string }
  | { type: "editProject"; projectId: string }
  | { type: "editClient"; clientId: string }
  | null;

export default function TeamStructure({ org: initialOrg, canEdit }: { org: Org; canEdit: boolean }) {
  const router = useRouter();
  const [org, setOrg] = useState<Org>(initialOrg);
  useEffect(() => setOrg(initialOrg), [initialOrg]);
  const [error, setError] = useState<string | null>(null);
  // Persist an edit; on failure show why and reload the real structure.
  async function persist(payload: TeamOp): Promise<{ id?: string } | null> {
    setError(null);
    const res = await fetch("/api/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error ?? `Couldn't save (${res.status}).`); router.refresh(); return null; }
    router.refresh();
    return data;
  }
  const [route, setRoute] = useState<Route>({ level: "overview" });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showArchived, setShowArchived] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  /* ---------- hash routing ---------- */
  useEffect(() => {
    const sync = () => setRoute(parseHash());
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const navigate = (hash: string, keepHighlight = false) => {
    if (!keepHighlight) setHighlight(null);
    setMenuFor(null); setSearchOpen(false);
    if (window.location.hash === hash) setRoute(parseHash());
    else window.location.hash = hash;
  };
  const goOverview = () => navigate("#/");
  const goDivision = (id: string) => navigate(`#/division/${id}`);
  const goClient = (id: string) => navigate(`#/client/${id}`);
  const goProject = (clientId: string, projectId: string) => navigate(`#/client/${clientId}/project/${projectId}`);

  /* ---------- lookups ---------- */
  const roles = useMemo(() => allRoles(org), [org]);
  const projectsFlat = useMemo(() => allProjects(org), [org]);
  const isOpen = (id: string) => expanded.has(id);
  const toggle = (id: string) => setExpanded((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  function findClient(o: Org, clientId: string) { for (const d of o.divisions) { const c = d.clients.find((x) => x.id === clientId); if (c) return { d, c }; } return null; }
  function findProject(o: Org, projectId: string) { for (const d of o.divisions) for (const c of d.clients) { const p = c.projects.find((x) => x.id === projectId); if (p) return { d, c, p }; } return null; }
  const shownProjects = (c: Client) => c.projects.filter((p) => !p.archived || showArchived);
  const clientPeopleIds = (c: Client) => Array.from(new Set(shownProjects(c).flatMap(projectPeopleIds)));
  const divisionClients = (d: Org["divisions"][number]) => d.clients.filter((c) => !c.archived || showArchived);
  const divisionStats = (d: Org["divisions"][number]) => {
    const cs = divisionClients(d); const projs = cs.flatMap(shownProjects);
    return { clients: cs.length, projects: projs.length, people: new Set(projs.flatMap(projectPeopleIds)).size };
  };
  const archivedCount = org.divisions.reduce((n, d) => n + d.clients.filter((c) => c.archived).length + d.clients.reduce((m, c) => m + c.projects.filter((p) => p.archived).length, 0), 0);

  const curDivision = route.level === "division" ? org.divisions.find((d) => d.id === route.divisionId) : undefined;
  const curClient = route.level === "client" || route.level === "project" ? findClient(org, route.clientId) : null;
  const curProject = route.level === "project" ? findProject(org, route.projectId) : null;

  /* ---------- centre the org tree + apply the collapse rule per page ---------- */
  const scrollRef = useRef<HTMLDivElement>(null);
  const recentre = () => { const el = scrollRef.current; if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; };
  // Re-centre on route/data changes AND after expansion reshapes the tree, so
  // the root stays in view when the client-page auto-expand widens it.
  useLayoutEffect(() => { const id = requestAnimationFrame(recentre); return () => cancelAnimationFrame(id); }, [route, org, showArchived, expanded]);
  // Bring a search-highlighted person into view once their page has rendered.
  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => document.querySelector('[data-hl="1"]')?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }), 320);
    return () => clearTimeout(t);
  }, [highlight, route]);
  useEffect(() => {
    // Client page: project branches default EXPANDED when a client has <= 2 projects.
    if (route.level === "client") {
      const f = findClient(org, route.clientId);
      if (f) { const projs = shownProjects(f.c); if (projs.length <= 2) setExpanded((s) => { const n = new Set(s); projs.forEach((p) => { n.add(`p:${p.id}`); orderedGroups(p).forEach((g) => n.add(gid(p.id, g.role))); }); return n; }); }
    }
  }, [route, showArchived, org]);

  /* ---------- mutations (central store) ---------- */
  function mutate(fn: (o: Org) => void) { setOrg((prev) => { const n = structuredClone(prev); fn(n); return n; }); }
  function addPlacement(o: Org, personId: string, projectId: string, role: string) {
    for (const d of o.divisions) for (const c of d.clients) for (const p of c.projects) if (p.id === projectId) {
      let grp = p.groups.find((x) => x.role === role);
      if (!grp) { grp = { role, personIds: [] }; p.groups.push(grp); }
      if (!grp.personIds.includes(personId)) grp.personIds.push(personId);
    }
    setExpanded((s) => new Set(s).add(gid(projectId, role)).add(`p:${projectId}`));
  }
  function removePlacement(o: Org, personId: string, projectId: string, role: string) {
    for (const d of o.divisions) for (const c of d.clients) for (const p of c.projects) if (p.id === projectId) {
      const grp = p.groups.find((x) => x.role === role);
      if (grp) grp.personIds = grp.personIds.filter((id) => id !== personId);
      p.groups = p.groups.filter((x) => x.personIds.length > 0 || DEFAULT_ROLES.includes(x.role));
    }
  }
  async function addClient(divisionId: string, name: string, kind: Client["kind"]) {
    const r = await persist({ op: "addClient", divisionId, name, kind });
    if (!r?.id) return;
    const id = r.id;
    mutate((o) => { o.divisions.find((d) => d.id === divisionId)?.clients.push({ id, name, kind, projects: [] }); });
    goClient(id); // navigate straight to the new client's page
  }
  async function addProject(clientId: string, name: string, type: string, team: { personId: string; role: string }[]) {
    const r = await persist({ op: "addProject", clientId, name, type, team });
    if (!r?.id) return;
    const id = r.id;
    mutate((o) => { const f = findClient(o, clientId); if (!f) return; f.c.projects.push({ id, name, type, groups: DEFAULT_ROLES.map((role) => ({ role, personIds: [] })) }); team.forEach((t) => addPlacement(o, t.personId, id, t.role)); });
    setExpanded((s) => { const n = new Set(s).add(`c:${clientId}`).add(`p:${id}`); DEFAULT_ROLES.forEach((r) => n.add(gid(id, r))); return n; });
    goProject(clientId, id); // navigate straight to the new project tree page
  }

  /* ---------- global search ---------- */
  const results = useMemo(() => {
    const t = search.trim().toLowerCase(); if (!t) return null;
    const people = Object.values(org.people).filter((p) => p.name.toLowerCase().includes(t) || p.title.toLowerCase().includes(t)).slice(0, 6);
    const clients: { c: Client; dName: string }[] = []; const projects: { p: Project; cId: string; label: string }[] = [];
    for (const d of org.divisions) for (const c of d.clients) {
      if (c.name.toLowerCase().includes(t)) clients.push({ c, dName: d.name });
      for (const p of c.projects) if (p.name.toLowerCase().includes(t)) projects.push({ p, cId: c.id, label: `${c.name} · ${d.name}` });
    }
    return { people, clients: clients.slice(0, 5), projects: projects.slice(0, 5) };
  }, [search, org]);
  function personFirstPlacement(personId: string) {
    for (const d of org.divisions) for (const c of d.clients) for (const p of c.projects) if (p.groups.some((g) => g.personIds.includes(personId))) return { clientId: c.id, projectId: p.id };
    return null;
  }
  function goToPerson(personId: string) {
    const pl = personFirstPlacement(personId);
    setHighlight(personId); setSearch(""); setSearchOpen(false);
    if (pl) navigate(`#/client/${pl.clientId}/project/${pl.projectId}`, true);
  }

  /* ================= reusable tree nodes ================= */
  function MenuBtn({ k }: { k: string }) {
    return (
      <button onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === k ? null : k); }} aria-label="More options" className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
      </button>
    );
  }
  function MenuPanel({ k, archived, onEdit, onArchive }: { k: string; archived: boolean; onEdit: () => void; onArchive: () => void }) {
    if (menuFor !== k) return null;
    return (
      <div className="absolute right-2 top-11 z-30 w-36 overflow-hidden rounded-xl border border-slate-200 bg-canvas-raised py-1 shadow-lift">
        <button onClick={(e) => { e.stopPropagation(); setMenuFor(null); onEdit(); }} className="block w-full px-3.5 py-1.5 text-left text-[12.5px] text-slate-700 transition-colors hover:bg-slate-100">Edit</button>
        <button onClick={(e) => { e.stopPropagation(); setMenuFor(null); onArchive(); }} className="block w-full px-3.5 py-1.5 text-left text-[12.5px] text-slate-600 transition-colors hover:bg-slate-100">{archived ? "Restore" : "Archive"}</button>
      </div>
    );
  }
  function DashedSlot({ label, sub, w = 150, onClick }: { label: string; sub?: string; w?: number; onClick: () => void }) {
    return (
      <button onClick={onClick} style={{ width: w }} className="flex flex-col items-center gap-1 rounded-2xl border border-dashed border-slate-300 px-3 py-4 text-slate-500 transition-colors hover:border-brand-500/50 hover:text-slate-700">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
        <span className="text-[11.5px] font-medium">{label}</span>
        {sub && <span className="text-[10.5px]">{sub}</span>}
      </button>
    );
  }
  function PersonCard({ pid, projectId, role }: { pid: string; projectId?: string; role?: string }) {
    const person = org.people[pid]; if (!person) return null;
    const hit = highlight === pid;
    return (
      <button onClick={() => setSelected(pid)} data-hl={hit ? "1" : undefined}
        className={`card relative w-[178px] shrink-0 overflow-visible px-4 pb-3.5 pt-9 text-center transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 ${hit ? "ring-2 ring-brand-500/70 shadow-glow" : ""}`}>
        <span className="absolute -top-6 left-1/2 -translate-x-1/2"><Photo person={person} size={52} /></span>
        <span className="absolute left-2.5 top-2.5"><CountBadge n={person.tasks} /></span>
        <p className="truncate text-[13px] font-semibold text-slate-900">{person.name}</p>
        <p className="mt-0.5 truncate text-[11.5px] text-slate-500">{role ?? person.title}</p>
        <p className="mt-1 truncate text-[11px] text-slate-500">{person.country} {person.flag}</p>
      </button>
    );
  }
  function RolePillNode({ project, role, personIds }: { project: Project; role: string; personIds: string[] }) {
    const id = gid(project.id, role);
    const a = ACCENT[roleAccent(role)];
    const open = isOpen(id);
    return (
      <li>
        <div className="flex flex-col items-center gap-1.5">
          <button onClick={() => toggle(id)} className={`chip ${a.pill} gap-2 px-3 py-1 text-[12px] transition-transform hover:scale-[1.03]`}>
            <span className="font-semibold tracking-tight">{role}</span>
            <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-slate-900/10 px-1 text-[10px] tabular-nums">{personIds.length}</span>
          </button>
          <AddBtn label="Add" onClick={() => setModal({ type: "add", projectId: project.id, role })} />
        </div>
        {open && (
          <ul>
            {personIds.length > 0
              ? personIds.map((pid) => <li key={pid}><PersonCard pid={pid} projectId={project.id} role={role} /></li>)
              : <li><DashedSlot label="Add person" onClick={() => setModal({ type: "add", projectId: project.id, role })} /></li>}
          </ul>
        )}
      </li>
    );
  }
  // variant: "branch" (on client page — header opens the project page) | "root" (the project page itself)
  function ProjectNode({ project, clientId, variant = "branch" }: { project: Project; clientId: string; variant?: "branch" | "root" }) {
    const id = `p:${project.id}`;
    const open = variant === "root" ? true : isOpen(id);
    const groups = orderedGroups(project);
    const people = projectPeopleIds(project).length;
    return (
      <li>
        <div className="relative">
          <div className={`card w-[220px] overflow-hidden px-4 py-3 text-left ${project.archived ? "opacity-60" : ""}`}>
            <span className="absolute inset-x-0 top-0 h-[3px] bg-slate-200" />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {variant === "branch"
                    ? <button onClick={() => goProject(clientId, project.id)} className="truncate text-[13px] font-semibold text-slate-900 transition-colors hover:text-brand-500">{project.name}</button>
                    : <p className="truncate text-[13px] font-semibold text-slate-900">{project.name}</p>}
                  {project.archived && <span className="chip bg-slate-100 text-slate-400 px-1.5 py-0 text-[10px]">archived</span>}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">{project.type ? project.type + " · " : ""}{people} {people === 1 ? "person" : "people"}</p>
              </div>
              <div className="flex items-center gap-0.5">
                <MenuBtn k={id} />
                {variant === "branch" && <Toggle open={open} onClick={() => { toggle(id); if (!open) setExpanded((s) => { const n = new Set(s); groups.forEach((g) => n.add(gid(project.id, g.role))); return n; }); }} />}
              </div>
            </div>
            <div className="mt-2 flex items-center gap-1 border-t border-slate-200 pt-2">
              <AddBtn onClick={() => setModal({ type: "add", projectId: project.id })} />
              {variant === "branch" && <button onClick={() => goProject(clientId, project.id)} className="ml-auto text-[11px] font-medium text-brand-500 hover:underline">Open →</button>}
            </div>
          </div>
          <MenuPanel k={id} archived={!!project.archived}
            onEdit={() => setModal({ type: "editProject", projectId: project.id })}
            onArchive={async () => { if (await persist({ op: "archiveProject", projectId: project.id, archived: !project.archived })) mutate((o) => { const f = findProject(o, project.id); if (f) f.p.archived = !f.p.archived; }); }} />
        </div>
        {open && <ul>{groups.map((grp) => <RolePillNode key={grp.role} project={project} role={grp.role} personIds={grp.personIds} />)}</ul>}
      </li>
    );
  }

  /* ================= page views ================= */
  function renderOverview() {
    return (
      <div>
        <div className="mb-7">
          <h1 className="text-[28px] font-semibold leading-none tracking-tight text-slate-900">Team Structure</h1>
          <p className="mt-2.5 text-[14px] text-slate-500">Three divisions, one company. Open a division to drill in.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {org.divisions.map((d) => {
            const s = divisionStats(d); const a = ACCENT[d.accent];
            return (
              <button key={d.id} onClick={() => goDivision(d.id)} className="card-interactive relative overflow-hidden p-6 text-left">
                <span className={`absolute inset-x-0 top-0 h-1 ${a.bar}`} />
                <div className="flex items-center gap-3">
                  <span className={`chip ${a.pill} px-2.5 py-1 text-[12px] font-semibold`}>{d.name}</span>
                </div>
                <div className="mt-6 grid grid-cols-3 gap-2">
                  {[["Clients", s.clients], ["Projects", s.projects], ["People", s.people]].map(([l, v]) => (
                    <div key={l as string}><p className="text-[24px] font-semibold leading-none tabular-nums text-slate-900">{v}</p><p className="mt-1 text-[11px] text-slate-500">{l}</p></div>
                  ))}
                </div>
                <p className="mt-6 text-[12px] font-medium text-brand-500">Open division →</p>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  function renderDivision(d: Org["divisions"][number]) {
    const a = ACCENT[d.accent]; const s = divisionStats(d); const clients = divisionClients(d);
    return (
      <div>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className={`chip ${a.pill} px-2.5 py-1 text-[12px] font-semibold`}>{d.name}</span>
            <p className="mt-2.5 text-[13px] text-slate-500">{s.clients} clients / brands · {s.projects} projects · {s.people} people</p>
          </div>
          <button className="btn-primary" onClick={() => setModal({ type: "addClient", divisionId: d.id })}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            Add client or brand
          </button>
        </div>
        {clients.length === 0 ? (
          <div className="flex justify-center py-8"><DashedSlot label="Add client / brand" sub="Nothing here yet" w={220} onClick={() => setModal({ type: "addClient", divisionId: d.id })} /></div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {clients.map((c) => {
              const ppl = clientPeopleIds(c).map((id) => org.people[id]).filter(Boolean);
              const projs = shownProjects(c);
              const cid = `c:${c.id}`;
              return (
                <div key={c.id} className="relative">
                  <button onClick={() => goClient(c.id)} className={`card-interactive w-full p-5 text-left ${c.archived ? "opacity-60" : ""}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold text-slate-900">{c.name}</p>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <span className={`chip ${c.kind === "client" ? "bg-sky-100 text-sky-700" : "bg-violet-100 text-violet-700"} px-2 py-0 text-[10px]`}>{c.kind === "client" ? "External" : c.kind === "brand" ? "Internal" : c.kind}</span>
                          {c.archived && <span className="chip bg-slate-100 text-slate-400 px-2 py-0 text-[10px]">archived</span>}
                        </div>
                      </div>
                    </div>
                    <div className="mt-4 flex items-center justify-between">
                      <MiniAvatars people={ppl} />
                      <p className="text-[12px] text-slate-500">{projs.length} project{projs.length === 1 ? "" : "s"} · {ppl.length} {ppl.length === 1 ? "person" : "people"}</p>
                    </div>
                  </button>
                  <div className="absolute right-3 top-3"><MenuBtn k={cid} /></div>
                  <MenuPanel k={cid} archived={!!c.archived} onEdit={() => setModal({ type: "editClient", clientId: c.id })} onArchive={async () => { if (await persist({ op: "archiveClient", clientId: c.id, archived: !c.archived })) mutate((o) => { const f = findClient(o, c.id); if (f) f.c.archived = !f.c.archived; }); }} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  function renderClient(c: Client, dv: Org["divisions"][number]) {
    const projs = shownProjects(c); const cid = `c:${c.id}`;
    return (
      <div>
        {c.archived && <ArchivedBanner kind="client" onRestore={async () => { if (await persist({ op: "archiveClient", clientId: c.id, archived: false })) mutate((o) => { const f = findClient(o, c.id); if (f) f.c.archived = false; }); }} />}
        <div ref={scrollRef} className="-mx-5 overflow-x-auto px-5 pb-6 md:-mx-10 md:px-10">
          <div className="orgtree min-w-max md:mx-auto md:w-max">
            <ul>
              <li>
                <div className="relative">
                  <div className={`card relative w-[240px] overflow-hidden px-4 py-3.5 text-left ${c.archived ? "opacity-60" : ""}`}>
                    <span className={`absolute inset-x-0 top-0 h-[3px] ${ACCENT[dv.accent].bar}`} />
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-[14px] font-semibold text-slate-900">{c.name}</p>
                          <span className="chip bg-slate-100 text-slate-500 px-1.5 py-0 text-[10px]">{c.kind}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">{projs.length} project{projs.length === 1 ? "" : "s"} · {clientPeopleIds(c).length} people</p>
                      </div>
                      <MenuBtn k={cid} />
                    </div>
                    <div className="mt-2 border-t border-slate-200 pt-2"><AddBtn label="Add project" onClick={() => setModal({ type: "addProject", clientId: c.id })} /></div>
                  </div>
                  <MenuPanel k={cid} archived={!!c.archived} onEdit={() => setModal({ type: "editClient", clientId: c.id })} onArchive={async () => { if (await persist({ op: "archiveClient", clientId: c.id, archived: !c.archived })) mutate((o) => { const f = findClient(o, c.id); if (f) f.c.archived = !f.c.archived; }); }} />
                </div>
                {projs.length > 0
                  ? <ul>{projs.map((p) => <ProjectNode key={p.id} project={p} clientId={c.id} variant="branch" />)}</ul>
                  : <ul><li><DashedSlot label="Add project" sub="No projects yet" w={190} onClick={() => setModal({ type: "addProject", clientId: c.id })} /></li></ul>}
              </li>
            </ul>
          </div>
        </div>
      </div>
    );
  }

  function renderProject(p: Project, c: Client) {
    return (
      <div>
        {p.archived && <ArchivedBanner kind="project" onRestore={async () => { if (await persist({ op: "archiveProject", projectId: p.id, archived: false })) mutate((o) => { const f = findProject(o, p.id); if (f) f.p.archived = false; }); }} />}
        <div ref={scrollRef} className="-mx-5 overflow-x-auto px-5 pb-6 md:-mx-10 md:px-10">
          <div className="orgtree min-w-max md:mx-auto md:w-max">
            {/* ProjectNode already renders its own <li> */}
            <ul><ProjectNode project={p} clientId={c.id} variant="root" /></ul>
          </div>
        </div>
      </div>
    );
  }

  function ArchivedBanner({ kind, onRestore }: { kind: string; onRestore: () => void }) {
    return (
      <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-amber-500/[0.08] px-4 py-2.5">
        <p className="text-[13px] text-amber-800">This {kind} is archived — hidden from the default view.</p>
        <button onClick={onRestore} className="btn-subtle text-[12px]">Restore</button>
      </div>
    );
  }
  function NotFound({ what }: { what: string }) {
    return (
      <div className="card flex flex-col items-center gap-2 px-6 py-16 text-center">
        <p className="text-[15px] font-medium text-slate-700">{what} not found</p>
        <p className="text-[13px] text-slate-500">It may have been renamed or removed.</p>
        <button onClick={goOverview} className="btn-primary mt-2">Back to overview</button>
      </div>
    );
  }

  /* ---------- breadcrumb ---------- */
  const crumbs: { label: string; onClick?: () => void }[] = [{ label: BRAND.name, onClick: goOverview }];
  if (route.level === "division" && curDivision) crumbs.push({ label: curDivision.name });
  if ((route.level === "client" || route.level === "project") && curClient) {
    crumbs.push({ label: curClient.d.name, onClick: () => goDivision(curClient.d.id) });
    crumbs.push({ label: curClient.c.name, onClick: route.level === "project" ? () => goClient(curClient.c.id) : undefined });
  }
  if (route.level === "project" && curProject) crumbs.push({ label: curProject.p.name });

  return (
    <div className="space-y-6">
      {/* click-away layer for node menus & search */}
      {(menuFor || searchOpen) && <div className="fixed inset-0 z-20" onClick={() => { setMenuFor(null); setSearchOpen(false); }} />}

      {/* top toolbar (present on every page) */}
      <div className="relative z-30 flex flex-wrap items-center justify-between gap-3">
        {/* Breadcrumb */}
        <nav className="flex flex-wrap items-center gap-1 text-[13px]">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <span className="text-slate-600">/</span>}
              {c.onClick ? <button onClick={c.onClick} className="rounded-md px-1.5 py-0.5 font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900">{c.label}</button>
                : <span className="px-1.5 py-0.5 font-medium text-slate-900">{c.label}</span>}
            </span>
          ))}
        </nav>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Global search */}
          <div className="relative">
            <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
            <input value={search} onChange={(e) => { setSearch(e.target.value); setSearchOpen(true); }} onFocus={() => setSearchOpen(true)} placeholder="Search people, clients, projects…" className="input w-64 pl-9" />
            {searchOpen && results && (results.people.length + results.clients.length + results.projects.length > 0) && (
              <div className="absolute right-0 top-11 z-40 max-h-[60vh] w-80 overflow-y-auto rounded-xl border border-slate-200 bg-canvas-raised p-1.5 shadow-lift">
                {results.people.length > 0 && <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">People</p>}
                {results.people.map((p) => (
                  <button key={p.id} onClick={() => goToPerson(p.id)} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-slate-100">
                    <Photo person={p} size={26} ring="ring-transparent" /><span className="min-w-0"><span className="block truncate text-[13px] font-medium text-slate-800">{p.name}</span><span className="block truncate text-[11px] text-slate-500">{p.title}</span></span>
                  </button>
                ))}
                {results.clients.length > 0 && <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Clients / brands</p>}
                {results.clients.map(({ c, dName }) => (
                  <button key={c.id} onClick={() => goClient(c.id)} className="block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-[13px] text-slate-800 transition-colors hover:bg-slate-100">{c.name} <span className="text-slate-500">· {dName}</span></button>
                ))}
                {results.projects.length > 0 && <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Projects</p>}
                {results.projects.map(({ p, cId, label }) => (
                  <button key={p.id} onClick={() => goProject(cId, p.id)} className="block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-[13px] text-slate-800 transition-colors hover:bg-slate-100">{p.name} <span className="text-slate-500">· {label}</span></button>
                ))}
              </div>
            )}
          </div>

          {/* Show archived toggle */}
          <button onClick={() => setShowArchived((v) => !v)} className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium tracking-tight transition-colors ${showArchived ? "bg-slate-200 text-slate-900" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"}`}>
            <span className={`flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${showArchived ? "bg-brand-500" : "bg-slate-200"}`}><span className={`h-3 w-3 rounded-full bg-white transition-transform ${showArchived ? "translate-x-3" : ""}`} /></span>
            Show archived{archivedCount > 0 ? ` (${archivedCount})` : ""}
          </button>

          <button className="btn-primary" onClick={() => setModal({ type: "add" })}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            Add person
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700" aria-label="Dismiss">✕</button>
        </div>
      )}
      {!canEdit && (
        <p className="mb-4 rounded-xl bg-slate-100 px-4 py-2.5 text-[12px] text-slate-500">You can view the whole structure. Leads and CEO/Ops can change it; project PMs can manage their own team.</p>
      )}

      {/* page content */}
      {route.level === "overview" && renderOverview()}
      {route.level === "division" && (curDivision ? renderDivision(curDivision) : <NotFound what="Division" />)}
      {route.level === "client" && (curClient ? renderClient(curClient.c, curClient.d) : <NotFound what="Client" />)}
      {route.level === "project" && (curProject ? renderProject(curProject.p, curProject.c) : <NotFound what="Project" />)}

      {/* Detail panel */}
      {selected && org.people[selected] && (
        <PersonPanel person={org.people[selected]} org={org} onClose={() => setSelected(null)}
          onEdit={() => setModal({ type: "edit", personId: selected })}
          onReassign={(from) => setModal({ type: "reassign", personId: selected, from })}
          onRemove={(projectId, role, projectName) => setModal({ type: "remove", personId: selected, projectId, role, projectName })}
          onOpenProject={(clientId, projectId) => { setSelected(null); goProject(clientId, projectId); }} />
      )}

      {/* Modals */}
      {modal?.type === "add" && (
        <AddPersonModal org={org} projects={projectsFlat} roles={roles} ctx={modal} onClose={() => setModal(null)}
          onSave={async (personId, targets) => {
            for (const t of targets) if (!(await persist({ op: "addPlacement", projectId: t.projectId, userId: personId, role: t.role }))) return;
            mutate((o) => { targets.forEach((t) => addPlacement(o, personId, t.projectId, t.role)); }); setModal(null); setHighlight(personId); setSelected(personId);
          }} />
      )}
      {modal?.type === "edit" && org.people[modal.personId] && (
        <EditPersonModal person={org.people[modal.personId]} onClose={() => setModal(null)}
          onSave={async (patch) => { const pid = modal.personId; if (!(await persist({ op: "editPerson", userId: pid, ...patch }))) return; mutate((o) => { Object.assign(o.people[pid], patch, patch.country !== undefined ? { flag: COUNTRY_FLAGS[patch.country] ?? (patch.country ? "🌐" : "") } : {}); }); setModal(null); }} />
      )}
      {modal?.type === "reassign" && (
        <ReassignModal org={org} projects={projectsFlat} roles={roles} from={modal.from} personName={org.people[modal.personId]?.name ?? ""} onClose={() => setModal(null)}
          onSave={async (target, move) => {
            const m = modal;
            if (!(await persist({ op: "addPlacement", projectId: target.projectId, userId: m.personId, role: target.role }))) return;
            if (move && !(await persist({ op: "removePlacement", projectId: m.from.projectId, userId: m.personId, role: m.from.role }))) return;
            mutate((o) => { if (move) removePlacement(o, m.personId, m.from.projectId, m.from.role); addPlacement(o, m.personId, target.projectId, target.role); }); setModal(null);
          }} />
      )}
      {modal?.type === "remove" && (
        <ConfirmModal title="Remove from project"
          body={<>Remove <b className="text-slate-800">{org.people[modal.personId]?.name}</b> from <b className="text-slate-800">{modal.projectName}</b>? Their profile stays in other projects.</>}
          confirmLabel="Remove" onCancel={() => setModal(null)}
          onConfirm={async () => { const m = modal; setModal(null); if (await persist({ op: "removePlacement", projectId: m.projectId, userId: m.personId, role: m.role })) mutate((o) => removePlacement(o, m.personId, m.projectId, m.role)); }} />
      )}
      {modal?.type === "addClient" && (
        <AddClientModal divisionName={org.divisions.find((d) => d.id === modal.divisionId)?.name ?? ""} onClose={() => setModal(null)}
          onSave={(name, kind) => { addClient(modal.divisionId, name, kind); setModal(null); }} />
      )}
      {modal?.type === "addProject" && (
        <AddProjectModal org={org} clients={allClients(org)} roles={roles} defaultClientId={modal.clientId} onClose={() => setModal(null)}
          onSave={(clientId, name, type, team) => { addProject(clientId, name, type, team); setModal(null); }} />
      )}
      {modal?.type === "editProject" && findProject(org, modal.projectId) && (
        <EditProjectModal project={findProject(org, modal.projectId)!.p} onClose={() => setModal(null)}
          onSave={async (patch) => { const pid = modal.projectId; if (!(await persist({ op: "editProject", projectId: pid, name: patch.name, type: patch.type ?? "" }))) return; mutate((o) => { const f = findProject(o, pid); if (f) Object.assign(f.p, patch); }); setModal(null); }} />
      )}
      {modal?.type === "editClient" && findClient(org, modal.clientId) && (
        <EditClientModal client={findClient(org, modal.clientId)!.c} onClose={() => setModal(null)}
          onSave={async (patch) => { const cid = modal.clientId; if (!(await persist({ op: "editClient", clientId: cid, ...patch }))) return; mutate((o) => { const f = findClient(o, cid); if (f) Object.assign(f.c, patch); }); setModal(null); }} />
      )}
    </div>
  );
}

/* ================================================================= */
function PersonPanel({ person, org, onClose, onEdit, onReassign, onRemove, onOpenProject }: {
  person: Person; org: Org; onClose: () => void; onEdit: () => void;
  onReassign: (from: { projectId: string; role: string }) => void;
  onRemove: (projectId: string, role: string, projectName: string) => void;
  onOpenProject: (clientId: string, projectId: string) => void;
}) {
  const places = personPlacements(org, person.id);
  const projByName = new Map(allProjects(org).map((p) => [p.name, p.id]));
  const clientByProjectName = new Map<string, string>();
  for (const d of org.divisions) for (const c of d.clients) for (const p of c.projects) clientByProjectName.set(p.name, c.id);
  return (
    <>
      <div className="fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-[2px] animate-page" onClick={onClose} />
      <aside className="fixed inset-y-0 right-0 z-50 w-full max-w-[400px] animate-scale-in overflow-y-auto border-l border-slate-200 bg-canvas-raised p-6 shadow-lift">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3.5">
            <Photo person={person} size={64} ring="ring-white" />
            <div>
              <p className="text-[17px] font-semibold tracking-tight text-slate-900">{person.name}</p>
              <p className="text-[13px] text-slate-500">{person.title}</p>
              <p className="mt-0.5 text-[12px] text-slate-500">{person.country} {person.flag}</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg></button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="card px-4 py-3"><p className="text-[11px] text-slate-500">Projects</p><p className="mt-1 text-[22px] font-semibold tabular-nums text-slate-900">{places.length}</p></div>
          <div className="card px-4 py-3"><p className="text-[11px] text-slate-500">Open tasks</p><p className="mt-1 text-[22px] font-semibold tabular-nums text-slate-900">{person.tasks}</p></div>
        </div>

        <div className="mt-5 flex items-center justify-between">
          <p className="text-[13px] font-semibold text-slate-800">Placements</p>
          <button onClick={onEdit} className="btn-subtle text-[12px]">Edit profile</button>
        </div>
        <div className="mt-2 space-y-2">
          {places.length === 0 && <p className="text-[13px] text-slate-500">Not assigned to any project.</p>}
          {places.map((pl, i) => {
            const projectId = projByName.get(pl.project)!; const clientId = clientByProjectName.get(pl.project)!;
            const a = ACCENT[roleAccent(pl.role)];
            return (
              <div key={i} className="card px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <button onClick={() => onOpenProject(clientId, projectId)} className="min-w-0 text-left">
                    <p className="truncate text-[13px] font-medium text-slate-800 hover:text-brand-500">{pl.project}</p>
                    <p className="truncate text-[11px] text-slate-500">{pl.division} · {pl.client}</p>
                  </button>
                  <span className={`chip ${a.pill}`}>{pl.role}</span>
                </div>
                <div className="mt-2 flex gap-2 border-t border-slate-200 pt-2">
                  <button onClick={() => onReassign({ projectId, role: pl.role })} className="text-[12px] text-slate-500 hover:text-brand-500">Reassign</button>
                  <button onClick={() => onRemove(projectId, pl.role, pl.project)} className="text-[12px] text-slate-500 hover:text-rose-600">Remove</button>
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    </>
  );
}

/* ---------- Modal shell ---------- */
function ModalShell({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-[2px] animate-page" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-50 w-[min(94vw,460px)] -translate-x-1/2 -translate-y-1/2 animate-scale-in">
        <div className="card max-h-[85vh] overflow-y-auto bg-canvas-raised p-6 shadow-lift">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-[16px] font-semibold tracking-tight text-slate-900">{title}</h3>
            <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg></button>
          </div>
          {children}
        </div>
      </div>
    </>
  );
}

function RoleSelect({ roles, value, onChange, placeholder = "Select role", createLabel = "New name" }: { roles: string[]; value: string; onChange: (v: string) => void; placeholder?: string; createLabel?: string }) {
  const [creating, setCreating] = useState(false);
  if (creating)
    return (
      <div className="flex gap-2">
        <input autoFocus className="input" placeholder={createLabel} value={value} onChange={(e) => onChange(e.target.value)} />
        <button className="btn-subtle" onClick={() => setCreating(false)}>Pick</button>
      </div>
    );
  return (
    <div className="flex gap-2">
      <select className="input" value={roles.includes(value) ? value : ""} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>{placeholder}</option>
        {roles.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      <button className="btn-subtle whitespace-nowrap" onClick={() => { setCreating(true); onChange(""); }}>+ New</button>
    </div>
  );
}

function AddPersonModal({ org, projects, roles, ctx, onClose, onSave }: {
  org: Org; projects: ReturnType<typeof allProjects>; roles: string[];
  ctx: { projectId?: string; role?: string; divisionId?: string };
  onClose: () => void; onSave: (personId: string, targets: { projectId: string; role: string }[]) => void | Promise<void>;
}) {
  const [personId, setPersonId] = useState("");
  const [role, setRole] = useState(ctx.role ?? "");
  const [busy, setBusy] = useState(false);
  const scoped = ctx.divisionId ? projects.filter((p) => p.divisionId === ctx.divisionId) : projects;
  const [sel, setSel] = useState<Set<string>>(new Set(ctx.projectId ? [ctx.projectId] : []));
  const valid = personId && role.trim() && sel.size > 0;
  const people = Object.values(org.people).sort((a, b) => a.name.localeCompare(b.name));
  async function save() {
    setBusy(true);
    await onSave(personId, Array.from(sel).map((projectId) => ({ projectId, role: role.trim() })));
    setBusy(false);
  }
  return (
    <ModalShell title="Add person to a project" onClose={onClose}>
      <div className="space-y-4">
        <div><label className="label">Person</label>
          <select className="input" value={personId} onChange={(e) => setPersonId(e.target.value)}>
            <option value="" disabled>Select a teammate</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.title ? ` · ${p.title}` : ""}</option>)}
          </select>
          <p className="mt-1 text-xs text-slate-400">New teammate? Create their account in <a href="/admin?tab=users" className="text-brand-600 hover:underline">Admin → Users</a> first.</p>
        </div>
        <div><label className="label">Role</label><RoleSelect roles={roles} value={role} onChange={setRole} /></div>
        <div>
          <label className="label">Assign to projects</label>
          <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-1.5">
            {scoped.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] text-slate-700 hover:bg-slate-100">
                <input type="checkbox" className="accent-brand-500" checked={sel.has(p.id)} onChange={(e) => setSel((s) => { const n = new Set(s); e.target.checked ? n.add(p.id) : n.delete(p.id); return n; })} />
                <span className="truncate">{p.name} <span className="text-slate-500">· {p.clientName}</span></span>
              </label>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!valid || busy} onClick={save}>{busy ? "Saving…" : "Add person"}</button>
        </div>
      </div>
    </ModalShell>
  );
}

function EditPersonModal({ person, onClose, onSave }: { person: Person; onClose: () => void; onSave: (patch: Partial<Person>) => void }) {
  const [name, setName] = useState(person.name);
  const [title, setTitle] = useState(person.title);
  const [country, setCountry] = useState(person.country);
  return (
    <ModalShell title="Edit profile" onClose={onClose}>
      <div className="space-y-4">
        <div><label className="label">Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><label className="label">Role / title</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div><label className="label">Country</label>
          <select className="input" value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value="">—</option>
            {Object.keys(COUNTRY_FLAGS).map((c) => <option key={c} value={c}>{c} {COUNTRY_FLAGS[c]}</option>)}
          </select>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), title: title.trim(), country })}>Save</button>
        </div>
      </div>
    </ModalShell>
  );
}

function ReassignModal({ projects, roles, from, personName, onClose, onSave }: {
  org: Org; projects: ReturnType<typeof allProjects>; roles: string[];
  from: { projectId: string; role: string }; personName: string;
  onClose: () => void; onSave: (target: { projectId: string; role: string }, move: boolean) => void;
}) {
  const [projectId, setProjectId] = useState("");
  const [role, setRole] = useState(from.role);
  const [move, setMove] = useState(true);
  return (
    <ModalShell title="Reassign" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-[13px] text-slate-500">Move <b className="text-slate-800">{personName}</b> to another project.</p>
        <div><label className="label">Target project</label>
          <select className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="" disabled>Select project</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.clientName}</option>)}
          </select>
        </div>
        <div><label className="label">Role</label><RoleSelect roles={roles} value={role} onChange={setRole} /></div>
        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-slate-700">
          <input type="checkbox" className="accent-brand-500" checked={move} onChange={(e) => setMove(e.target.checked)} />
          Remove from current project (move instead of copy)
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!projectId || !role.trim()} onClick={() => onSave({ projectId, role: role.trim() }, move)}>Reassign</button>
        </div>
      </div>
    </ModalShell>
  );
}

function ConfirmModal({ title, body, confirmLabel, onCancel, onConfirm }: { title: string; body: React.ReactNode; confirmLabel: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <ModalShell title={title} onClose={onCancel}>
      <p className="text-[13px] leading-relaxed text-slate-600">{body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button className="btn-danger" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </ModalShell>
  );
}

/* ---------- Add client / brand ---------- */
const CLIENT_KINDS: { value: Client["kind"]; label: string }[] = [
  { value: "client", label: "External client" },
  { value: "brand", label: "Internal brand" },
  { value: "product", label: "Product" },
  { value: "program", label: "Program" },
];
function AddClientModal({ divisionName, onClose, onSave }: { divisionName: string; onClose: () => void; onSave: (name: string, kind: Client["kind"]) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Client["kind"]>("client");
  return (
    <ModalShell title="Add client / brand" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-[13px] text-slate-500">Adding to <b className="text-slate-800">{divisionName}</b>. Internal brands and products are added exactly like external clients.</p>
        <div><label className="label">Name</label><input autoFocus className="input" placeholder="e.g. Northwind Studio" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><label className="label">Type</label>
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Client["kind"])}>
            {CLIENT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!name.trim()} onClick={() => onSave(name.trim(), kind)}>Add</button>
        </div>
      </div>
    </ModalShell>
  );
}

/* ---------- Add project ---------- */
const PROJECT_TYPES = ["Retainer", "Campaign", "Launch", "Website", "Content", "Product", "Internal"];
function AddProjectModal({ org, clients, roles, defaultClientId, onClose, onSave }: {
  org: Org; clients: ReturnType<typeof allClients>; roles: string[]; defaultClientId?: string;
  onClose: () => void; onSave: (clientId: string, name: string, type: string, team: { personId: string; role: string }[]) => void;
}) {
  const [name, setName] = useState("");
  const [clientId, setClientId] = useState(defaultClientId ?? "");
  const [type, setType] = useState("");
  const [team, setTeam] = useState<{ personId: string; role: string }[]>([]);
  const people = Object.values(org.people);
  const valid = name.trim() && clientId;
  const roleOptions = Array.from(new Set([...DEFAULT_ROLES, ...roles]));
  return (
    <ModalShell title="Add project" onClose={onClose}>
      <div className="space-y-4">
        <div><label className="label">Project name</label><input autoFocus className="input" placeholder="e.g. Spring Campaign" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><label className="label">Belongs to</label>
          <select className="input" value={clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value="" disabled>Select client / brand</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.division}</option>)}
          </select>
        </div>
        <div><label className="label">Project type</label><RoleSelect roles={PROJECT_TYPES} value={type} onChange={setType} placeholder="Select type" createLabel="New type" /></div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="label mb-0">Initial team <span className="text-slate-400">(optional)</span></label>
            <button className="btn-subtle text-[12px]" onClick={() => setTeam((t) => [...t, { personId: "", role: "" }])}>+ Add teammate</button>
          </div>
          {team.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 px-3 py-3 text-center text-[12px] text-slate-500">Starts with empty role slots — add people now or later.</p>
          ) : (
            <div className="space-y-2">
              {team.map((row, i) => (
                <div key={i} className="flex items-center gap-2">
                  <select className="input" value={row.personId} onChange={(e) => setTeam((t) => t.map((r, j) => j === i ? { ...r, personId: e.target.value } : r))}>
                    <option value="" disabled>Person</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <select className="input w-auto" value={row.role} onChange={(e) => setTeam((t) => t.map((r, j) => j === i ? { ...r, role: e.target.value } : r))}>
                    <option value="" disabled>Role</option>
                    {roleOptions.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <button onClick={() => setTeam((t) => t.filter((_, j) => j !== i))} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-rose-600" aria-label="Remove">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!valid} onClick={() => onSave(clientId, name.trim(), type.trim(), team.filter((r) => r.personId && r.role))}>Add project</button>
        </div>
      </div>
    </ModalShell>
  );
}

/* ---------- Edit project / client ---------- */
function EditProjectModal({ project, onClose, onSave }: { project: Project; onClose: () => void; onSave: (patch: Partial<Project>) => void }) {
  const [name, setName] = useState(project.name);
  const [type, setType] = useState(project.type ?? "");
  return (
    <ModalShell title="Edit project" onClose={onClose}>
      <div className="space-y-4">
        <div><label className="label">Project name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><label className="label">Project type</label><RoleSelect roles={PROJECT_TYPES} value={type} onChange={setType} placeholder="Select type" createLabel="New type" /></div>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), type: type.trim() || undefined })}>Save</button>
        </div>
      </div>
    </ModalShell>
  );
}
function EditClientModal({ client, onClose, onSave }: { client: Client; onClose: () => void; onSave: (patch: Partial<Client>) => void }) {
  const [name, setName] = useState(client.name);
  const [kind, setKind] = useState<Client["kind"]>(client.kind);
  return (
    <ModalShell title="Edit client / brand" onClose={onClose}>
      <div className="space-y-4">
        <div><label className="label">Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><label className="label">Type</label>
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Client["kind"])}>
            {CLIENT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), kind })}>Save</button>
        </div>
      </div>
    </ModalShell>
  );
}


