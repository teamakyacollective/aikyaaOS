import type { SessionUser } from "@/lib/auth";

export const hasDb = !!process.env.TEST_DATABASE_URL;
if (hasDb) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

export function sessionUser(over: Partial<SessionUser> & { id: string }): SessionUser {
  return {
    name: "Test User",
    email: "test@example.com",
    title: null,
    capacityHours: 40,
    avatarColor: "#000",
    roles: [],
    isCeo: false,
    isFinance: false,
    isSales: false,
    isLead: false,
    ...over,
  };
}
