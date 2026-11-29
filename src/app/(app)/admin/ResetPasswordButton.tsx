"use client";

import { useState } from "react";

// Sends a one-time password reset link. If email isn't configured, shows the
// link so the admin can share it directly.
export default function ResetPasswordButton({ userId }: { userId: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ emailed: boolean; link: string } | { error: string } | null>(null);

  async function send() {
    setBusy(true);
    const res = await fetch(`/api/admin/users/${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sendPasswordReset: true }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setResult(res.ok ? { emailed: data.emailed, link: data.link } : { error: data.error ?? "Failed." });
  }

  return (
    <span className="flex flex-col items-end gap-1">
      <button className="text-xs text-brand-600 hover:underline" disabled={busy} onClick={send}>
        {busy ? "Sending…" : "send reset link"}
      </button>
      {result && "error" in result && <span className="text-xs text-rose-600">{result.error}</span>}
      {result && "link" in result && (
        <span className="max-w-xs text-right text-xs text-slate-500">
          {result.emailed ? "Emailed. " : "Email isn't set up, so share this link (valid 1 hour): "}
          {!result.emailed && <input readOnly className="input mt-1 text-xs" value={result.link} onFocus={(e) => e.target.select()} />}
        </span>
      )}
    </span>
  );
}
