import { Suspense } from "react";
import { redirect } from "next/navigation";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { ResumenPlan } from "@/features/suscripcion/components/ResumenPlan";
import { PanelPago } from "@/features/suscripcion/pagos/components/PanelPago";
import { obtenerEstadoPagos } from "@/features/suscripcion/pagos/queries";
import { obtenerUsoPlan } from "@/features/suscripcion/queries";

interface PlanPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function ContenidoPlan({ searchParams }: PlanPageProps) {
  const sesion = await requerirContextoNegocio();
  if (sesion.contexto.rol !== "owner") {
    redirect("/agenda");
  }
  const [uso, estado, { pago }] = await Promise.all([
    obtenerUsoPlan(sesion),
    obtenerEstadoPagos(sesion),
    searchParams,
  ]);
  return (
    <div className="grid gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">Plan y uso</h1>
      <PanelPago
        suscripcion={uso.suscripcion}
        estado={estado}
        aviso={typeof pago === "string" ? pago : undefined}
      />
      <ResumenPlan uso={uso} />
    </div>
  );
}

export default function PlanPage({ searchParams }: PlanPageProps) {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoPlan searchParams={searchParams} />
    </Suspense>
  );
}
