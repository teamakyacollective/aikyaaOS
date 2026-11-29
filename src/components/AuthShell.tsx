// Centered card layout shared by the sign-in and password reset pages.
export default function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-5">
      {/* ambient brand wash */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[-14%] h-[560px] w-[560px] -translate-x-1/2 rounded-full opacity-[0.18] blur-[130px]"
        style={{ background: "radial-gradient(circle, #7b68ee, transparent 70%)" }}
      />
      <div className="animate-page relative w-full max-w-[380px]">
        <div className="mb-9 flex flex-col items-center text-center">
          <img src="/logo.svg" alt="" className="mb-5 h-14 w-14 rounded-2xl object-contain shadow-soft" />
          <h1 className="text-[26px] font-semibold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="mt-2 text-[14px] text-slate-500">{subtitle}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}
