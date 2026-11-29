"use client";

import Link from "next/link";
import { useState } from "react";
import AuthShell from "@/components/AuthShell";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) setDone(data.message);
    else setError(data.error ?? "Something went wrong.");
  }

  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a link to choose a new one.">
      {done ? (
        <div className="card space-y-4 p-7 text-center shadow-lift">
          <p className="text-[14px] text-slate-600">{done}</p>
          <Link href="/login" className="text-[13px] text-brand-600 hover:underline">Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="card space-y-5 p-7 shadow-lift">
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </div>
          {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-700">{error}</p>}
          <button className="btn-primary h-11 w-full text-sm" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
          <p className="text-center"><Link href="/login" className="text-[13px] text-slate-500 hover:underline">Back to sign in</Link></p>
        </form>
      )}
    </AuthShell>
  );
}
