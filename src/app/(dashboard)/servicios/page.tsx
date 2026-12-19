import { Suspense } from "react";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { PlaceholderSeccion } from "@/components/layout/PlaceholderSeccion";
import { requerirContextoNegocio } from "@/features/negocio/queries";

async function ContenidoServicios() {
  await requerirContextoNegocio();
  return (
    <PlaceholderSeccion
      titulo="Servicios"
      descripcion="Aquí crearás y editarás los servicios que ofreces, con duración y precio."
    />
  );
}

export default function ServiciosPage() {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoServicios />
    </Suspense>
  );
}
