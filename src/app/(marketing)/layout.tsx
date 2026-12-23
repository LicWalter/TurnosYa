import Link from "next/link";
import type { ReactNode } from "react";

const ENLACE =
  "inline-flex min-h-11 items-center rounded-lg px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087c60]";

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-[#f5faf7] text-[#113e37]">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-3 py-3 sm:px-6">
        <Link
          href="/"
          className={`${ENLACE} text-2xl font-bold tracking-[-0.04em]`}
        >
          Turno<span className="text-[#087c60]">Ya</span>
        </Link>
        <nav aria-label="Principal" className="flex text-sm font-medium">
          <Link href="/precios" className={ENLACE}>
            Precios
          </Link>
          <Link href="/login" className={ENLACE}>
            Iniciar sesión
          </Link>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 pb-16 sm:px-8">
        {children}
      </main>
      <footer className="border-t border-[#d3e5dc]">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-4 px-3 py-4 text-sm text-[#41635b] sm:px-6">
          <p className="px-2">TurnoYa, hecho en Colombia</p>
          <nav aria-label="Pie de página" className="flex flex-wrap">
            <Link href="/precios" className={ENLACE}>
              Precios
            </Link>
            <Link href="/terminos" className={ENLACE}>
              Términos
            </Link>
            <Link href="/privacidad" className={ENLACE}>
              Privacidad
            </Link>
            <Link href="/registro" className={ENLACE}>
              Crear cuenta
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
