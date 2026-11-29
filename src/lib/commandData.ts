import { LOCALE, CURRENCY, CURRENCY_SYMBOL, useIndianNumbering } from "./brand";

// Command Center — data model + derivations.
// Everything downstream (KPIs, digest, people, health tree, decision queue,
// trends) is *derived* from these primitives — nothing is manually reported.
// The primitives are loaded from the database by src/lib/commandServer.ts and
// passed to the client component as one CommandData object.

export type Division = string; // division slug

export type Business = { id: string; name: string; division: Division; kind: "client" | "brand" | "product" | "program" };
export type Person = { id: string; name: string; role: string; color: string; loadH: number; capacityH: number };
export type Vertical = { name: string; progress: number };
export type Project = {
  id: string; name: string; businessId: string; division: Division;
  health: "on_track" | "at_risk" | "delayed";
  milestone: { name: string; date: string };
  verticals: Vertical[];
};
export type TaskStatus = "in_progress" | "blocked" | "done";
export type Task = {
  id: string; title: string; assigneeId: string; businessId: string; projectId: string; division: Division;
  vertical: string; stage: string; status: TaskStatus; due: string; completedAt?: string;
  escalation: 0 | 1 | 2 | 3 | 4; blockedReason?: string;
};
export type Deal = { id: string; name: string; businessId: string; division: Division; value: number; stage: string; lastActivity: string; wonAwaitingConversion?: boolean };
export type Invoice = { id: string; businessId: string; division: Division; label: string; amount: number; status: "overdue" | "sent" | "paid"; due: string; paidAt?: string; needsApproval?: boolean };
export type Extension = { id: string; taskId: string; requestedBy: string; extraDays: number; reason: string };


export type Trends = {
  onTimeThisWeek: number; onTimeLastWeek: number;
  slowestStage: { name: string; avgDays: number };
  utilization: number;
  billed: number; collected: number;
};

export type CommandData = {
  divisions: { id: Division; label: string }[];
  businesses: Business[];
  people: Person[];
  projects: Project[];
  tasks: Task[];
  deals: Deal[];
  invoices: Invoice[];
  extensions: Extension[];
  trends: Trends;
};

export function lookups(data: CommandData) {
  const people = new Map(data.people.map((p) => [p.id, p]));
  const businesses = new Map(data.businesses.map((b) => [b.id, b]));
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  return {
    personById: (id: string): Person =>
      people.get(id) ?? { id, name: "Unknown", role: "", color: "#94a3b8", loadH: 0, capacityH: 40 },
    businessById: (id: string): Business =>
      businesses.get(id) ?? { id, name: "—", division: "", kind: "client" },
    projectById: (id: string): Project | undefined => projects.get(id),
  };
}

/* ---------------- helpers ---------------- */
export function money(n: number) {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency", currency: CURRENCY, maximumFractionDigits: 0,
  }).format(n);
}

export function moneyShort(n: number) {
  if (useIndianNumbering) {
    if (n >= 10000000) return CURRENCY_SYMBOL + (n / 10000000).toFixed(2).replace(/\.00$/, "") + "Cr";
    if (n >= 100000) return CURRENCY_SYMBOL + (n / 100000).toFixed(2).replace(/\.00$/, "") + "L";
    return money(n);
  }
  if (n >= 1000000000) return CURRENCY_SYMBOL + (n / 1000000000).toFixed(2).replace(/\.00$/, "") + "B";
  if (n >= 1000000) return CURRENCY_SYMBOL + (n / 1000000).toFixed(2).replace(/\.00$/, "") + "M";
  if (n >= 1000) return CURRENCY_SYMBOL + (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return money(n);
}

const DAY = 86400000;
// Whole calendar-day difference: a task due yesterday is 1 day overdue.
// Dates are "YYYY-MM-DD" in the viewer's local calendar.
export function daysOverdue(due: string) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const d = new Date(due + "T00:00:00");
  return Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / DAY);
}

/** Local calendar date ("YYYY-MM-DD") of an ISO timestamp. */
export function localDay(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function isDueToday(due: string) {
  return daysOverdue(due) === 0;
}
export function isOverdue(t: Task) {
  return t.status !== "done" && daysOverdue(t.due) > 0;
}
export function rungLabel(level: number) {
  return level >= 4 ? "Forced review" : level >= 3 ? "Escalated to owner" : level >= 2 ? "PM escalated" : level >= 1 ? "PM notified" : "Flagged";
}
export function fmtDate(d: string) {
  return new Date(d + "T00:00:00").toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
}

/**
 * The server sends timestamps as ISO strings; the derivations work on local
 * calendar days. Convert once, in the browser, so "today" matches the viewer.
 */
export function toLocalDays(data: CommandData): CommandData {
  const day = (v: string) => (v.length > 10 ? localDay(v) : v);
  return {
    ...data,
    projects: data.projects.map((p) => ({ ...p, milestone: { ...p.milestone, date: p.milestone.date ? day(p.milestone.date) : "" } })),
    tasks: data.tasks.map((t) => ({ ...t, due: day(t.due), completedAt: t.completedAt ? day(t.completedAt) : undefined })),
    deals: data.deals.map((d) => ({ ...d, lastActivity: day(d.lastActivity) })),
    invoices: data.invoices.map((i) => ({ ...i, due: day(i.due), paidAt: i.paidAt ? day(i.paidAt) : undefined })),
  };
}
