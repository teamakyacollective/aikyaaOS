import { describe, it, expect } from "vitest";
import { productionEnvProblems } from "@/lib/env";

const good = {
  DATABASE_URL: "postgresql://x",
  SESSION_SECRET: "a".repeat(64),
  FINANCE_PASSWORD: "finance-password-1",
  CRON_SECRET: "cron-secret-value",
} as unknown as NodeJS.ProcessEnv;

describe("productionEnvProblems", () => {
  it("accepts a complete configuration", () => {
    expect(productionEnvProblems(good)).toEqual([]);
  });

  it("rejects placeholder and missing secrets", () => {
    const names = productionEnvProblems({
      DATABASE_URL: "postgresql://x",
      SESSION_SECRET: "change-me-in-production",
      FINANCE_PASSWORD: "change-me",
    } as unknown as NodeJS.ProcessEnv).map((p) => p.name);
    expect(names).toEqual(["SESSION_SECRET", "FINANCE_PASSWORD", "CRON_SECRET"]);
  });

  it("rejects a short session secret", () => {
    const problems = productionEnvProblems({ ...good, SESSION_SECRET: "short-but-not-placeholder" });
    expect(problems.map((p) => p.name)).toEqual(["SESSION_SECRET"]);
  });

  it("requires bucket credentials for S3 storage", () => {
    const names = productionEnvProblems({ ...good, STORAGE_DRIVER: "s3" }).map((p) => p.name);
    expect(names).toEqual(["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]);
  });
});
