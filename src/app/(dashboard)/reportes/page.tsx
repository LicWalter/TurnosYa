import { Suspense } from "react";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { PlaceholderSeccion } from "@/components/layout/PlaceholderSeccion";
import { requerirContextoNegocio } from "@/features/negocio/queries";

async function ContenidoReportes() {
  await requerirContextoNegocio();
  return (
    <PlaceholderSeccion
      titulo="Reportes"
      descripcion="Aquí verás ingresos, ocupación y ausencias de tu negocio."
    />
  );
}

export default function ReportesPage() {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoReportes />
    </Suspense>
  );
}
