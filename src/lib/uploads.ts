// Allowed invoice file types, checked by extension *and* file signature so a
// renamed HTML/script file can't be uploaded as a "PDF".

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

export const UPLOAD_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export function sniffType(data: Uint8Array): string | null {
  const starts = (...bytes: number[]) => bytes.every((b, i) => data[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf"; // %PDF-
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x52, 0x49, 0x46, 0x46) && data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50) {
    return "image/webp"; // RIFF....WEBP
  }
  return null;
}

/** Returns the content type if the file is allowed, or an error message. */
export function validateUpload(ext: string, data: Uint8Array): { type: string } | { error: string } {
  const expected = UPLOAD_TYPES[ext.toLowerCase()];
  if (!expected) return { error: `Allowed types: ${Object.keys(UPLOAD_TYPES).join(", ")}` };
  const actual = sniffType(data);
  if (actual !== expected) return { error: "The file's contents don't match its extension." };
  return { type: expected };
}
