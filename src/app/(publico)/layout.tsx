import Link from "next/link";
import type { ReactNode } from "react";

export default function PublicoLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-[#f5faf7] text-[#113e37]">
      <header className="border-b border-[#dcece5] bg-white/70">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center rounded-lg text-xl font-bold tracking-[-0.04em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087c60]"
          >
            Turno<span className="text-[#087c60]">Ya</span>
          </Link>
          <span className="text-xs text-[#41635b]">Reserva en línea</span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-16 pt-5 sm:px-6">
        {children}
      </main>
    </div>
  );
}
