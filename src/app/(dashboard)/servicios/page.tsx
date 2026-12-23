import { Suspense } from "react";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { listarServicios } from "@/features/servicios/queries";
import { GestionServicios } from "@/features/servicios/components/GestionServicios";

async function ContenidoServicios() {
  const { contexto } = await requerirContextoNegocio();
  const servicios = await listarServicios();

  return (
    <GestionServicios
      serviciosIniciales={servicios}
      puedeEditar={contexto.rol === "owner"}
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
