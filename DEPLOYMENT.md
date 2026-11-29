# Deploying Nucleus OS

Nucleus OS is one Next.js app plus a PostgreSQL database. Pick a host, set the
environment variables below, and deploy. The app refuses to start in
production if a required secret is missing or still a placeholder, so a
misconfiguration fails loudly instead of running insecurely.

## 1. Required environment variables

| Variable | What |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `FINANCE_PASSWORD` | Extra password on the Money section (10+ chars) |
| `CRON_SECRET` | `openssl rand -hex 32`. Protects `/api/cron/escalations` |
| `APP_URL` | Your public URL, e.g. `https://ops.yourcompany.com` (used in emailed links) |
| `EMAIL_PROVIDER` + keys | `resend` or `smtp`, so password reset emails actually send |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | First admin account, used once by `npm run db:setup` |

Everything else (uploads, WhatsApp, error webhook, branding) is optional. See
`.env.example` for the full list with comments.

## 2. Pick a host

The escalation engine sweeps every 60 seconds inside the server. That needs a
server that stays running, or an external cron.

### Option A — Railway or Render (recommended)

Always-on container + managed Postgres. Roughly $10–25/month for a small team.

1. Create a Postgres database on the platform and copy its URL to `DATABASE_URL`.
2. Create a web service from this GitHub repo. It builds from the `Dockerfile`.
3. Add a persistent disk/volume mounted at `/data` (for invoice uploads), **or**
   set `STORAGE_DRIVER=s3` with a Cloudflare R2 / S3 bucket.
4. Set the environment variables above.
5. Deploy. The container runs `prisma migrate deploy` on every start.
6. Once, run `npm run db:setup` from the platform's shell to create the admin
   account, then sign in and change the password under **Account**.
7. Health check path: `/api/health`.

### Option B — Vercel + Neon (serverless)

1. Create a Neon (or Supabase) Postgres database → `DATABASE_URL`.
2. Import the repo in Vercel. Build command: `npx prisma migrate deploy && npm run build`.
3. Set `ESCALATION_SCHEDULER=off` and `STORAGE_DRIVER=s3` (serverless has no persistent disk).
4. Add a cron in `vercel.json` calling `/api/cron/escalations` every minute
   (Vercel sends `Authorization: Bearer $CRON_SECRET` automatically).
   Per-minute crons need a paid Vercel plan.

### Option C — Your own VPS (Hetzner, DigitalOcean…)

`docker build -t nucleus . && docker run -d --env-file .env -p 3000:3000 -v nucleus-data:/data nucleus`
behind Caddy or nginx for HTTPS. Cheapest, but you own updates, backups and uptime.

### Running more than one instance

Set `ESCALATION_SCHEDULER=off` on every instance and call
`POST /api/cron/escalations` once a minute from a single scheduler (the sweep
is idempotent, but this avoids duplicate work). Use `STORAGE_DRIVER=s3` so all
instances see the same files. Rate limiting is stored in the database, so it
already works across instances.

## 3. Backups

- Turn on the host's automated daily Postgres backups (Railway, Render, Neon,
  Supabase all offer this).
- Additionally, `npm run backup` writes a gzipped `pg_dump` to `./backups`
  (or `BACKUP_DIR`) and, with `BACKUP_S3_URI` set, copies it off-site.
  Schedule it daily with the host's cron.
- Restore: `gunzip -c nucleus-YYYYMMDD.sql.gz | psql "$DATABASE_URL"`.
- Test a restore into a scratch database at least once before you rely on it.

## 4. Error monitoring

Every server error is logged as one JSON line (`"level":"error"`) with the
route, method and stack, so your host's log search works out of the box.

- Quick alerting: set `ERROR_WEBHOOK_URL` to a Slack or Discord incoming
  webhook and each error is posted there.
- Full error tracking: install Sentry with `npx @sentry/wizard@latest -i nextjs`
  and set `SENTRY_DSN`. The wizard wires into `src/instrumentation.ts`.
- Uptime: point UptimeRobot / Better Stack at `/api/health`.

## 5. Security notes

- `ActivityLog` is append-only at the database level: a trigger rejects every
  `UPDATE` and `DELETE`, including from the table owner.
- Sign-in is rate limited: 5 failures per email or 30 per IP in 15 minutes.
- Password reset links are single-use, expire after 1 hour, and only a hash is stored.
  Changing or resetting a password signs the user out of every other device.
- The Money section needs the role **and** `FINANCE_PASSWORD`. The unlock is tied to
  the user who entered it and lasts 8 hours.
- State-changing API calls from other origins are rejected, and standard security
  headers (HSTS, frame denial, nosniff) are set.
