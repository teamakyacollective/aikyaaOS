import { describe, it, expect } from "vitest";
import { safeEqual, clientIp } from "@/lib/secure";
import { safeKey, LocalStorage, createStorage, S3Storage } from "@/lib/storage";
import { validateUpload } from "@/lib/uploads";
import { isCrossOrigin } from "@/lib/api";
import { passwordProblem } from "@/lib/auth";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";

describe("safeEqual", () => {
  it("compares strings of any length", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});

describe("clientIp", () => {
  it("uses the first x-forwarded-for entry", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } });
    expect(clientIp(req)).toBe("1.2.3.4");
  });
});

describe("storage keys", () => {
  it("strips directories and rejects odd names", () => {
    expect(safeKey("../../etc/passwd")).toBe("passwd");
    expect(() => safeKey(".env")).toThrow();
    expect(() => safeKey("a b.pdf")).toThrow();
  });

  it("round-trips files on local disk", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "nucleus-"));
    const s = new LocalStorage(dir);
    await s.put("inv-1.pdf", Buffer.from("%PDF-1.4"), "application/pdf");
    expect((await s.get("inv-1.pdf"))?.toString()).toBe("%PDF-1.4");
    expect(await s.get("missing.pdf")).toBeNull();
  });

  it("picks the driver from the environment", () => {
    expect(createStorage({} as NodeJS.ProcessEnv)).toBeInstanceOf(LocalStorage);
    const s3 = createStorage({
      STORAGE_DRIVER: "s3", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s",
    } as unknown as NodeJS.ProcessEnv);
    expect(s3).toBeInstanceOf(S3Storage);
    expect(() => createStorage({ STORAGE_DRIVER: "s3" } as unknown as NodeJS.ProcessEnv)).toThrow();
  });
});

describe("validateUpload", () => {
  const pdf = new TextEncoder().encode("%PDF-1.7 ...");
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  it("accepts matching content", () => {
    expect(validateUpload(".pdf", pdf)).toEqual({ type: "application/pdf" });
    expect(validateUpload(".PNG", png)).toEqual({ type: "image/png" });
  });
  it("rejects disguised or unknown files", () => {
    expect(validateUpload(".pdf", new TextEncoder().encode("<html><script>"))).toHaveProperty("error");
    expect(validateUpload(".png", pdf)).toHaveProperty("error");
    expect(validateUpload(".exe", pdf)).toHaveProperty("error");
  });
});

describe("isCrossOrigin", () => {
  const req = (method: string, origin?: string) =>
    new Request("http://app.test/api/x", { method, headers: { host: "app.test", ...(origin ? { origin } : {}) } });
  it("allows same-origin and safe requests", () => {
    expect(isCrossOrigin(req("POST", "http://app.test"))).toBe(false);
    expect(isCrossOrigin(req("POST"))).toBe(false);
    expect(isCrossOrigin(req("GET", "https://evil.test"))).toBe(false);
  });
  it("blocks cross-site writes", () => {
    expect(isCrossOrigin(req("POST", "https://evil.test"))).toBe(true);
    expect(isCrossOrigin(req("PATCH", "null"))).toBe(true);
  });
});

describe("passwordProblem", () => {
  it("enforces a minimum length", () => {
    expect(passwordProblem("short")).toMatch(/at least 10/);
    expect(passwordProblem("long-enough-pw")).toBeNull();
  });
});
