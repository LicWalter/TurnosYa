import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { leerPeriodo, PERIODOS } from "@/features/reportes/agregaciones";
import { PanelReporte } from "@/features/reportes/components/PanelReporte";
import { obtenerReporte } from "@/features/reportes/queries";
import { formatearFechaLocalLegible } from "@/lib/fechas";
import { cn } from "@/lib/utils";

interface ReportesPageProps {
  searchParams: Promise<{ periodo?: string | string[] }>;
}

async function ContenidoReportes({ searchParams }: ReportesPageProps) {
  const sesion = await requerirContextoNegocio();
  const periodo = leerPeriodo((await searchParams).periodo);
  const resultado = await obtenerReporte(sesion, periodo);
  if (resultado.tipo === "sin_permiso") {
    redirect("/agenda");
  }
  return (
    <div className="grid gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">Reportes</h1>
      {resultado.tipo === "plan" ? (
        <section className="grid gap-2 rounded-xl border border-border bg-background p-4 sm:p-5">
          <h2 className="text-lg font-semibold">
            Los reportes están en el plan Pro
          </h2>
          <p className="text-sm text-muted-foreground">
            Muestran tus ingresos por día y por servicio, tus clientes
            frecuentes y cuántas personas no llegan a su cita.
          </p>
          <Link
            href="/ajustes/plan"
            className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
          >
            Comparar planes
          </Link>
        </section>
      ) : (
        <>
          <nav aria-label="Periodo" className="flex flex-wrap gap-2">
            {(Object.keys(PERIODOS) as (keyof typeof PERIODOS)[]).map(
              (clave) => (
                <Link
                  key={clave}
                  href={`/reportes?periodo=${clave}`}
                  aria-current={clave === periodo ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium",
                    clave === periodo
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background",
                  )}
                >
                  {PERIODOS[clave]}
                </Link>
              ),
            )}
          </nav>
          <p className="text-sm text-muted-foreground">
            Del {formatearFechaLocalLegible(resultado.rango.desde)} al{" "}
            {formatearFechaLocalLegible(resultado.rango.hasta)}
          </p>
          <PanelReporte reporte={resultado.reporte} />
        </>
      )}
    </div>
  );
}

export default function ReportesPage(props: ReportesPageProps) {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoReportes {...props} />
    </Suspense>
  );
}
