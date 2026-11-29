import path from "path";
import { withUser, ok, requireFinanceUnlocked } from "@/lib/api";
import { db } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { ValidationError } from "@/lib/tasks";
import { storage } from "@/lib/storage";
import { MAX_UPLOAD_BYTES, validateUpload } from "@/lib/uploads";

// Upload the CA-issued invoice file (multipart/form-data, field "file").
// Stored via src/lib/storage.ts (local disk or S3/R2) and served via /api/files/[name].
export const POST = withUser(async (req, user, params) => {
  await requireFinanceUnlocked(user);
  const invoice = await db.invoice.findFirst({ where: { id: params.id, archivedAt: null } });
  if (!invoice) throw new ValidationError("Invoice not found.");

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new ValidationError("Attach the invoice file (PDF or image).");
  if (file.size === 0) throw new ValidationError("File is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw new ValidationError("File too large (max 15 MB).");
  const ext = path.extname(file.name).toLowerCase();
  const data = Buffer.from(await file.arrayBuffer());
  const check = validateUpload(ext, data);
  if ("error" in check) throw new ValidationError(check.error);

  const stored = `${invoice.id}-${Date.now()}${ext}`;
  await storage().put(stored, data, check.type);

  await db.invoice.update({
    where: { id: invoice.id },
    data: { fileName: file.name, filePath: stored },
  });
  await logActivity({
    actorId: user.id, actorName: user.name,
    entityType: "invoice", entityId: invoice.id,
    action: "file_uploaded", toValue: file.name,
    meta: { size: file.size },
    clientId: invoice.clientId, projectId: invoice.projectId,
  });
  return ok({ filePath: stored });
});
