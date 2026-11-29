"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";

export default function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) return setError("The passwords don't match.");
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) setDone(true);
    else setError(data.error ?? "Something went wrong.");
  }

  if (!token) {
    return (
      <div className="card p-7 text-center shadow-lift">
        <p className="text-[14px] text-slate-600">This link is missing its reset code.</p>
        <Link href="/forgot-password" className="mt-3 inline-block text-[13px] text-brand-600 hover:underline">Request a new link</Link>
      </div>
    );
  }
  if (done) {
    return (
      <div className="card p-7 text-center shadow-lift">
        <p className="text-[14px] text-slate-600">Your password has been changed. You can sign in with it now.</p>
        <Link href="/login" className="btn-primary mt-4 inline-flex h-10 items-center px-5 text-sm">Sign in</Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="card space-y-5 p-7 shadow-lift">
      <div>
        <label className="label" htmlFor="password">New password</label>
        <input id="password" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={10} required />
        <p className="mt-1 text-xs text-slate-400">At least 10 characters.</p>
      </div>
      <div>
        <label className="label" htmlFor="confirm">Confirm new password</label>
        <input id="confirm" type="password" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
      </div>
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-700">{error}</p>}
      <button className="btn-primary h-11 w-full text-sm" disabled={busy}>{busy ? "Saving…" : "Set new password"}</button>
    </form>
  );
}
