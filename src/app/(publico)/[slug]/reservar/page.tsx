import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReservaWizard } from "@/features/reservas/components/ReservaWizard";
import {
  esSlugPublicoValido,
  obtenerNegocioPublico,
} from "@/features/reservas/publico";

interface PaginaReservarProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ servicio?: string | string[] }>;
}

// La disponibilidad y el negocio se leen sin caché compartida en cada
// solicitud; se permite que la navegación espere esos datos.
export const instant = false;

export async function generateMetadata({
  params,
}: PaginaReservarProps): Promise<Metadata> {
  const { slug } = await params;
  if (!esSlugPublicoValido(slug)) {
    return { title: "Reservar cita · TurnoYa" };
  }
  const datos = await obtenerNegocioPublico(slug);
  return {
    title: datos
      ? `Reservar cita en ${datos.negocio.nombre} · TurnoYa`
      : "Reservar cita · TurnoYa",
  };
}

export default async function PaginaReservar({
  params,
  searchParams,
}: PaginaReservarProps) {
  const { slug } = await params;
  if (!esSlugPublicoValido(slug)) {
    notFound();
  }
  const datos = await obtenerNegocioPublico(slug);
  if (!datos) {
    notFound();
  }

  const filtros = await searchParams;
  const servicioParam = Array.isArray(filtros.servicio)
    ? filtros.servicio[0]
    : filtros.servicio;
  const servicioInicialId =
    servicioParam &&
    datos.servicios.some((servicio) => servicio.id === servicioParam)
      ? servicioParam
      : null;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <p className="text-xs font-medium uppercase tracking-wide text-[#087c60]">
          {datos.negocio.nombre}
        </p>
        <h1 className="text-2xl font-bold tracking-[-0.03em]">
          Reserva tu cita
        </h1>
      </header>
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#dcece5] sm:p-5">
        <ReservaWizard
          slug={slug}
          negocio={datos.negocio}
          servicios={datos.servicios}
          profesionales={datos.profesionales}
          servicioInicialId={servicioInicialId}
        />
      </div>
    </div>
  );
}
