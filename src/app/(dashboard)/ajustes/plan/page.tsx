import { Suspense } from "react";
import { redirect } from "next/navigation";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { ResumenPlan } from "@/features/suscripcion/components/ResumenPlan";
import { obtenerUsoPlan } from "@/features/suscripcion/queries";

async function ContenidoPlan() {
  const sesion = await requerirContextoNegocio();
  if (sesion.contexto.rol !== "owner") {
    redirect("/agenda");
  }
  return (
    <div className="grid gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">Plan y uso</h1>
      <ResumenPlan uso={await obtenerUsoPlan(sesion)} />
    </div>
  );
}

export default function PlanPage() {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoPlan />
    </Suspense>
  );
}
