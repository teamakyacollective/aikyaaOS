import { db } from "./db";
import { COUNTRY_FLAGS, DIVISION_ACCENTS, DEFAULT_ROLES, type Client, type Org } from "./teamData";

// Builds the Team org tree from the database:
//   Division → Client (business) → Project → role groups (ProjectMember.role)
// The project's PM (Project.ownerId) always appears under "Project Manager".
export async function loadOrg(): Promise<Org> {
  const [divisions, users, openTasks] = await Promise.all([
    db.division.findMany({
      where: { archivedAt: null },
      orderBy: { sortOrder: "asc" },
      include: {
        clients: {
          orderBy: { name: "asc" },
          include: { projects: { orderBy: { createdAt: "asc" }, include: { members: true } } },
        },
      },
    }),
    db.user.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" } }),
    db.task.groupBy({ by: ["assigneeId"], where: { archivedAt: null, completedAt: null }, _count: { _all: true } }),
  ]);
  const taskCount = new Map(openTasks.map((t) => [t.assigneeId, t._count._all]));
  const active = new Set(users.map((u) => u.id));

  const people: Org["people"] = {};
  for (const u of users) {
    people[u.id] = {
      id: u.id,
      name: u.name,
      title: u.title ?? "",
      country: u.country ?? "",
      flag: u.country ? COUNTRY_FLAGS[u.country] ?? "🌐" : "",
      color: u.avatarColor,
      tasks: taskCount.get(u.id) ?? 0,
      email: u.email,
    };
  }

  return {
    people,
    divisions: divisions.map((d, i) => ({
      id: d.slug,
      name: d.name,
      accent: DIVISION_ACCENTS[i % DIVISION_ACCENTS.length],
      clients: d.clients.map((c) => ({
        id: c.id,
        name: c.name,
        kind: (c.category ?? (c.kind === "internal" ? "brand" : "client")) as Client["kind"],
        archived: !!c.archivedAt,
        projects: c.projects.map((p) => {
          const groups = new Map<string, string[]>(DEFAULT_ROLES.map((r) => [r, []]));
          const add = (role: string, userId: string) => {
            if (!active.has(userId)) return;
            const list = groups.get(role) ?? [];
            if (!list.includes(userId)) list.push(userId);
            groups.set(role, list);
          };
          add("Project Manager", p.ownerId);
          for (const m of p.members) add(m.role, m.userId);
          return {
            id: p.id,
            name: p.name,
            type: p.type ?? undefined,
            archived: !!p.archivedAt,
            groups: [...groups.entries()].map(([role, personIds]) => ({ role, personIds })),
          };
        }),
      })),
    })),
  };
}
