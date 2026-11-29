// Central place for secrets and environment checks.
//
// In production the app refuses to start with missing or placeholder secrets
// (see assertProductionEnv, called from src/instrumentation.ts). In
// development it falls back to clearly-marked dev values so `npm run dev`
// works out of the box.

const PLACEHOLDERS = new Set([
  "",
  "change-me",
  "change-me-in-production",
  "changeme",
  "changeme123",
  "dev-secret-do-not-use-in-prod",
]);

export function isProduction() {
  return process.env.NODE_ENV === "production";
}

function isBuildPhase() {
  return process.env.NEXT_PHASE === "phase-production-build";
}

function isPlaceholder(value: string | undefined) {
  return value === undefined || PLACEHOLDERS.has(value.trim());
}

export interface EnvProblem {
  name: string;
  problem: string;
}

/** Returns every problem with the production configuration (empty = OK). */
export function productionEnvProblems(env: NodeJS.ProcessEnv = process.env): EnvProblem[] {
  const problems: EnvProblem[] = [];
  if (!env.DATABASE_URL) problems.push({ name: "DATABASE_URL", problem: "is not set" });
  if (isPlaceholder(env.SESSION_SECRET)) {
    problems.push({ name: "SESSION_SECRET", problem: "is missing or a placeholder (generate with `openssl rand -hex 32`)" });
  } else if (env.SESSION_SECRET!.length < 32) {
    problems.push({ name: "SESSION_SECRET", problem: "must be at least 32 characters" });
  }
  if (isPlaceholder(env.FINANCE_PASSWORD)) {
    problems.push({ name: "FINANCE_PASSWORD", problem: "is missing or a placeholder" });
  } else if (env.FINANCE_PASSWORD!.length < 10) {
    problems.push({ name: "FINANCE_PASSWORD", problem: "must be at least 10 characters" });
  }
  if (isPlaceholder(env.CRON_SECRET)) {
    problems.push({ name: "CRON_SECRET", problem: "is missing (protects POST /api/cron/escalations)" });
  }
  if (env.STORAGE_DRIVER === "s3") {
    for (const name of ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) {
      if (!env[name]) problems.push({ name, problem: "is required when STORAGE_DRIVER=s3" });
    }
  }
  return problems;
}

export function assertProductionEnv() {
  if (!isProduction() || isBuildPhase()) return;
  const problems = productionEnvProblems();
  if (problems.length) {
    const list = problems.map((p) => `  - ${p.name} ${p.problem}`).join("\n");
    throw new Error(`Refusing to start: production configuration is incomplete.\n${list}`);
  }
}

function required(name: string, devFallback: string): string {
  const value = process.env[name];
  if (!isPlaceholder(value)) return value!;
  if (isProduction() && !isBuildPhase()) throw new Error(`${name} must be set in production.`);
  return devFallback;
}

export function sessionSecret() {
  return required("SESSION_SECRET", "dev-only-session-secret");
}

export function financePassword() {
  return required("FINANCE_PASSWORD", "change-me");
}

/** CRON_SECRET, or null when unset (allowed in development only). */
export function cronSecret(): string | null {
  const value = process.env.CRON_SECRET;
  if (!isPlaceholder(value)) return value!;
  if (isProduction()) throw new Error("CRON_SECRET must be set in production.");
  return null;
}

/** Public base URL, used to build links in emails (password reset). */
export function appUrl(req?: Request): string {
  const configured = process.env.APP_URL?.replace(/\/$/, "");
  if (configured) return configured;
  if (req) return new URL(req.url).origin;
  return "http://localhost:3000";
}
