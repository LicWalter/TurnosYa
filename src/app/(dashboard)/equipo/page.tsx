import { Suspense } from "react";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { PlaceholderSeccion } from "@/components/layout/PlaceholderSeccion";
import { requerirContextoNegocio } from "@/features/negocio/queries";

async function ContenidoEquipo() {
  await requerirContextoNegocio();
  return (
    <PlaceholderSeccion
      titulo="Equipo"
      descripcion="Aquí invitarás a tu equipo y asignarás los servicios que atiende cada profesional."
    />
  );
}

export default function EquipoPage() {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoEquipo />
    </Suspense>
  );
}
