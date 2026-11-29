import { execSync } from "child_process";

// Database tests run against TEST_DATABASE_URL — use a dedicated, empty
// database, never your dev or production one. Migrations and first-run setup
// are applied here; tests use unique values so reruns don't collide.
// Without TEST_DATABASE_URL, tests/db/* are skipped and only unit tests run.
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.warn("[tests] TEST_DATABASE_URL not set; skipping database tests.");
    return;
  }
  const env = { ...process.env, DATABASE_URL: url };
  execSync("npx prisma migrate deploy", { stdio: "inherit", env });
  execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env });
}
