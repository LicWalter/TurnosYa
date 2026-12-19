import { Suspense, type ReactNode } from "react";
import { BottomNav } from "@/components/layout/BottomNav";
import { CargandoPanel } from "@/components/layout/EstadosCarga";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { requerirContextoNegocio } from "@/features/negocio/queries";

async function PanelAutenticado({ children }: { children: ReactNode }) {
  const { contexto } = await requerirContextoNegocio();

  return (
    <div className="min-h-dvh bg-muted/30 lg:flex">
      <a
        href="#contenido-principal"
        className="sr-only z-50 rounded-lg bg-background px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:outline-2 focus:outline-ring"
      >
        Saltar al contenido
      </a>
      <Sidebar nombreNegocio={contexto.nombreNegocio} rol={contexto.rol} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          nombreNegocio={contexto.nombreNegocio}
          slug={contexto.slug}
          rol={contexto.rol}
        />
        <main
          id="contenido-principal"
          className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 sm:px-6 lg:pb-10"
        >
          {children}
        </main>
      </div>
      <BottomNav />
    </div>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<CargandoPanel />}>
      <PanelAutenticado>{children}</PanelAutenticado>
    </Suspense>
  );
}
