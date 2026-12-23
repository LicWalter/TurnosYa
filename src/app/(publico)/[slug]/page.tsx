import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { textoSobreColor } from "@/features/negocio/marca";
import {
  esSlugPublicoValido,
  obtenerNegocioPublico,
} from "@/features/reservas/publico";
import {
  formatearPrecioCop,
  precioCentavosACop,
} from "@/features/servicios/precio";
import { cn } from "@/lib/utils";

interface PaginaNegocioProps {
  params: Promise<{ slug: string }>;
}

// La página lee el negocio y sus servicios en cada solicitud (sin caché
// compartida); se permite que la navegación espere esos datos.
export const instant = false;

function descripcionDuracion(minutos: number): string {
  if (minutos < 60) {
    return `${minutos} min`;
  }
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return resto === 0 ? `${horas} h` : `${horas} h ${resto} min`;
}

export async function generateMetadata({
  params,
}: PaginaNegocioProps): Promise<Metadata> {
  const { slug } = await params;
  if (!esSlugPublicoValido(slug)) {
    return { title: "Negocio no encontrado · TurnoYa" };
  }
  const datos = await obtenerNegocioPublico(slug);
  if (!datos) {
    return { title: "Negocio no encontrado · TurnoYa" };
  }
  return {
    title: `${datos.negocio.nombre} · Reserva tu cita`,
    description: `Reserva tu cita en ${datos.negocio.nombre} en pocos pasos.`,
  };
}

export default async function PaginaNegocio({ params }: PaginaNegocioProps) {
  const { slug } = await params;
  if (!esSlugPublicoValido(slug)) {
    notFound();
  }
  const datos = await obtenerNegocioPublico(slug);
  if (!datos) {
    notFound();
  }

  const { negocio, servicios } = datos;

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#dcece5]">
        <p className="text-xs font-medium uppercase tracking-wide text-[#087c60]">
          Reserva en línea
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-[-0.03em]">
          {negocio.nombre}
        </h1>
        <p className="mt-2 text-sm text-[#41635b]">
          Elige un servicio, la persona que te atenderá, el día y la hora. En
          unos segundos verás tu resumen.
        </p>
        <div className="mt-4">
          <Link
            href={`/${slug}/reservar`}
            style={
              negocio.colorMarca
                ? {
                    backgroundColor: negocio.colorMarca,
                    color: textoSobreColor(negocio.colorMarca),
                  }
                : undefined
            }
            className={cn(
              buttonVariants({ variant: "default", size: "lg" }),
              "w-full",
            )}
          >
            Reservar cita
          </Link>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-label="Servicios">
        <h2 className="text-lg font-semibold">Servicios disponibles</h2>
        {servicios.length === 0 ? (
          <p className="rounded-lg border border-[#dcece5] bg-white p-4 text-sm text-[#41635b]">
            Este negocio todavía no tiene servicios activos para reservar.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {servicios.map((servicio) => (
              <li
                key={servicio.id}
                className="flex flex-col gap-3 rounded-xl bg-white p-4 ring-1 ring-[#dcece5] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <h3 className="font-semibold">{servicio.nombre}</h3>
                  <p className="mt-1 text-sm text-[#41635b]">
                    {descripcionDuracion(servicio.duracionMin)} ·{" "}
                    {formatearPrecioCop(
                      precioCentavosACop(servicio.precioCentavos),
                    )}
                  </p>
                </div>
                <Link
                  href={`/${slug}/reservar?servicio=${servicio.id}`}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "lg" }),
                    "shrink-0",
                  )}
                >
                  Reservar
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-center text-xs text-[#41635b]">
        Hecho con TurnoYa · Horarios de Colombia
      </p>
    </div>
  );
}
