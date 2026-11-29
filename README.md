# Nucleus OS

An operating system for running a services or product team — **one system, one login, one source of truth**.

It manages the complete lifecycle of work: **sales pipeline → project → verticals of work → tasks with enforced deadlines → tickets & change requests → assets & brand kits → milestones → invoices**, with an immutable timestamped activity log underneath everything.

> If work isn't in the tool, it doesn't exist.

Ships with **no demo data** — you create your own clients, projects, and people on first run.

## Quick start

Needs Node 20.9+ and Docker (for the local Postgres database).

```bash
npm install
cp .env.example .env        # defaults work for local dev
npm run db:up               # start Postgres (docker-compose.yml)
npm run db:setup            # apply migrations + create verticals, templates, and your admin account
npm run dev                 # http://localhost:3000
```

Sign in with the `ADMIN_EMAIL` / `ADMIN_PASSWORD` you set in `.env` (defaults to
`admin@example.com` / `changeme123`), then change it under **Account**.

**Going live?** See [DEPLOYMENT.md](DEPLOYMENT.md) for hosting options,
required secrets, backups and monitoring.

## Making it yours

Everything brand-specific lives in **one file**: [`src/lib/brand.ts`](src/lib/brand.ts).

```ts
export const BRAND = {
  name: "Nucleus",              // sidebar wordmark, company record
  productName: "Nucleus OS",    // page titles, login screen
  slug: "nucleus",              // cookie names, CSV export filenames
  emailDomain: "example.com",   // placeholder text, seeded admin address
};

export const LOCALE = "en-US";  // date + number formatting
export const CURRENCY = "USD";  // every money value in the app
```

Change those values (or set the matching `NEXT_PUBLIC_*` environment variables)
and the whole app follows — titles, wordmark, login copy, cookies, exports.

Set `LOCALE`/`CURRENCY` to whatever you bill in: `("en-GB", "GBP")`,
`("de-DE", "EUR")`, `("en-IN", "INR")`, and so on. Indian lakh/crore short
notation switches on automatically for `-IN` locales.

**Colours** live in [`tailwind.config.ts`](tailwind.config.ts) — swap the
`brand` ramp (and `--brand` in `src/app/globals.css`) to re-skin the entire
interface. Replace `public/logo.svg` with your own mark.

**Divisions** — the app ships with three generic ones (Client Services,
Products, Internal). Rename them in `prisma/seed.ts` before your first
`db:setup`, or edit them later in Admin.

## What's inside

| Module | Where |
|---|---|
| **Command Center** — live "who's on what", morning digest, project health (derived, not self-reported), overdue + escalation state | `/` |
| **My Work** — overdue pinned, today, this week; extension requests | `/my-work` |
| **Org tree** — Division → Client; internal brands/products are clients (`client_kind=internal`); "+ Add business" = new company live instantly | `/clients` |
| **Projects** — from templates (verticals + milestones + tasks with relative deadlines pre-attached), health board, archive-never-delete | `/projects` |
| **Boards** — kanban per vertical per project (drag & drop), list with overdue pinned, sheet, variation matrix | `/projects/[id]` |
| **Task detail** — pipeline stage mover, subtasks, comments, linked assets, extension requests, live escalation-ladder state, immutable timeline | `/tasks/[id]` |
| **Deadline & Escalation Engine** — no task/ticket/milestone without a due date (API-enforced); T−24h remind → T cross OVERDUE+PM → T+24h CEO → T+48h review + lock edits; sweeps every 60s | engine: `src/lib/escalation.ts` |
| **Tickets** — change/bug/revision; tasks in the Change Requests vertical, so they hit workload, deadlines, escalations automatically | project → Tickets |
| **CRM** — service pipeline (Won → one-click convert to Client+Project) and brand pipeline (Signed → fulfillment project); stale-deal detection | `/deals` |
| **Account** — change your password; admins can send reset links; self-serve "Forgot password?" by email | `/account` |
| **Asset Hub & Brand Kit** — link-based assets with metadata, chaining (footage → master → variation), deliverables auto-archive on terminal stage, access vault (who-has-what, never passwords) | client page |
| **Workload** — estimates vs capacity per person per week, green/amber/red, shown at assignment time | `/workload` |
| **Task sheets & reports** — filterable live sheets, CSV export, stage-duration analytics from the activity log | `/reports` |
| **Money** — invoice from milestone (tax rate pre-filled), statuses with auto-overdue, partial payments, billed vs collected | `/invoices` |
| **Activity Log** — append-only, immutable; actor or SYSTEM; powers timelines, sheets, analytics | `/activity` |
| **Admin** — vertical builder (custom pipelines, no code), escalation ladder editor, users & scoped roles, template editor | `/admin` |

## Hard rules enforced at the API layer

- `task.due_date` **cannot be null** — creation is rejected without it (same for milestones and tickets).
- **Exactly one assignee** per task.
- **Deadline edits require a reason**; the original date is stored and displayed forever; the PM is notified on every change.
- **Assignees cannot edit their own deadlines** — they submit extension requests which the PM/CEO approves or rejects (all logged).
- After T+48h overdue, deadline edits are **locked** (CEO only).
- The activity log has **no update or delete code path**. Deleting anything = archiving (`archivedAt`); rows are never destroyed.

## Stack

- **Next.js 15** (App Router, TypeScript) — one deployable app, responsive by default (v1 is mobile-web, no native apps)
- **Prisma + PostgreSQL** everywhere, with versioned migrations in `prisma/migrations`
- **Tailwind CSS** — no component library, fast loads
- Sessions: HMAC-signed cookie + DB session table, bcrypt passwords, DB-backed sign-in rate limiting
- Uploads: local disk or any S3-compatible bucket (`src/lib/storage.ts`)
- **Escalation engine**: in-process 60s sweep (`src/instrumentation.ts`) *and* an idempotent external-cron endpoint `POST /api/cron/escalations` (guard with `CRON_SECRET`) — both satisfy the "fires within 5 minutes" requirement
- Email (console / Resend / SMTP) and WhatsApp (console / Twilio) are pluggable providers — `src/lib/email.ts`, `src/lib/whatsapp.ts`

## Production notes

See [DEPLOYMENT.md](DEPLOYMENT.md). In short: Postgres, strong secrets (the app
refuses to start without them), `APP_URL`, an email provider, persistent or S3
storage for uploads, daily backups, and `/api/health` for uptime checks.

## Scripts

| Command | What |
|---|---|
| `npm run dev` | dev server |
| `npm run build && npm start` | production |
| `npm run db:up` | start local Postgres in Docker |
| `npm run db:setup` | apply migrations + first-run setup (skips setup if already done) |
| `npm run db:migrate` | create a new migration after editing `prisma/schema.prisma` |
| `npm run db:deploy` | apply pending migrations (production) |
| `npm run db:reset` | wipe and recreate the local dev database |
| `npm test` | unit tests; set `TEST_DATABASE_URL` to an empty database to include DB tests |
| `npm run backup` | gzipped `pg_dump` of `DATABASE_URL` |
| `npm run escalations:run` | one-off escalation sweep from the CLI |
| `npm run typecheck` | TypeScript check |
