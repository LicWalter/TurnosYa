import { Suspense } from "react";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import {
  obtenerPerfilEquipoStaff,
  obtenerResumenEquipo,
} from "@/features/equipo/queries";
import { GestionEquipo } from "@/features/equipo/components/GestionEquipo";
import { VistaEquipoStaff } from "@/features/equipo/components/VistaEquipoStaff";

async function ContenidoEquipo() {
  const { contexto } = await requerirContextoNegocio();

  if (contexto.rol === "staff") {
    const perfil = await obtenerPerfilEquipoStaff();
    return <VistaEquipoStaff perfil={perfil} />;
  }

  const resumen = await obtenerResumenEquipo();
  return <GestionEquipo resumenInicial={resumen} />;
}

export default function EquipoPage() {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoEquipo />
    </Suspense>
  );
}
