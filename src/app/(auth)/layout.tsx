import Link from "next/link";
import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-[#f5faf7] px-4 py-8 text-[#113e37] sm:justify-center sm:px-6">
      <header className="mb-6 w-full max-w-md text-center">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-lg px-2 text-2xl font-bold tracking-[-0.04em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087c60]"
        >
          Turno<span className="text-[#087c60]">Ya</span>
        </Link>
        <p className="mt-1 text-sm text-[#41635b]">
          Agenda de citas y recordatorios para tu negocio
        </p>
      </header>
      <main className="flex w-full max-w-md flex-col">{children}</main>
    </div>
  );
}
