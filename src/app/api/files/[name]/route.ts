import path from "path";
import { NextResponse } from "next/server";
import { withUser, requireFinanceUnlocked } from "@/lib/api";
import { ValidationError } from "@/lib/tasks";
import { storage, safeKey } from "@/lib/storage";
import { UPLOAD_TYPES } from "@/lib/uploads";

// Serves uploaded invoice files. Finance/CEO only (with the Money section
// unlocked) — same audience as the Money section.
export const GET = withUser(async (_req, user, params) => {
  await requireFinanceUnlocked(user);
  let name: string;
  try {
    name = safeKey(params.name); // no traversal
  } catch {
    throw new ValidationError("File not found.");
  }
  const data = await storage().get(name);
  if (!data) throw new ValidationError("File not found.");
  const type = UPLOAD_TYPES[path.extname(name).toLowerCase()] ?? "application/octet-stream";
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
