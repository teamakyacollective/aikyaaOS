import { describe, it, expect } from "vitest";
import { isStale } from "@/lib/deals";

describe("isStale", () => {
  const now = new Date("2026-06-10T00:00:00Z");
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86400_000);
  it("flags open deals with no recent activity", () => {
    expect(isStale({ stage: "proposal", lastActivityAt: daysAgo(6) }, now)).toBe(true);
    expect(isStale({ stage: "proposal", lastActivityAt: daysAgo(2) }, now)).toBe(false);
  });
  it("ignores closed deals", () => {
    expect(isStale({ stage: "won", lastActivityAt: daysAgo(30) }, now)).toBe(false);
    expect(isStale({ stage: "paid", lastActivityAt: daysAgo(30) }, now)).toBe(false);
  });
});
