import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { obtenerCitaPublicaPorToken } from "@/features/reservas/reserva";
import { normalizarTokenConfirmacion } from "@/features/reservas/schemas";
import { ETIQUETA_ESTADO_CITA } from "@/features/reservas/types";
import {
  formatearPrecioCop,
  precioCentavosACop,
} from "@/features/servicios/precio";
import { formatearRangoHorarioBogota } from "@/lib/fechas";
import { cn } from "@/lib/utils";

interface PaginaConfirmacionProps {
  params: Promise<{ slug: string; token: string }>;
}

// La cita se lee por token en cada solicitud, sin caché compartida.
export const instant = false;

export const metadata: Metadata = {
  title: "Tu cita — TurnoYa",
  description: "Revisa los detalles de tu cita y guárdala en tu calendario.",
  referrer: "no-referrer",
};

function descripcionDuracion(minutos: number): string {
  if (minutos < 60) {
    return `${minutos} min`;
  }
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return resto === 0 ? `${horas} h` : `${horas} h ${resto} min`;
}

export default async function PaginaConfirmacion({
  params,
}: PaginaConfirmacionProps) {
  const { slug, token } = await params;
  const tokenNormalizado = normalizarTokenConfirmacion(token);
  const cita = tokenNormalizado
    ? await obtenerCitaPublicaPorToken(slug, tokenNormalizado)
    : null;
  if (!tokenNormalizado || !cita) {
    notFound();
  }

  const cancelada = cita.estado === "cancelada";
  const confirmada = cita.estado === "confirmada";

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#dcece5]">
        <p className="text-xs font-medium uppercase tracking-wide text-[#087c60]">
          {cita.negocio.nombre}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-[-0.03em]">
          {confirmada
            ? "Tu cita está confirmada"
            : cancelada
              ? "Esta cita fue cancelada"
              : "Detalle de tu cita"}
        </h1>
        <p className="mt-2 text-sm text-[#41635b]">
          Guarda los detalles de tu cita y agrega el evento a tu calendario.
        </p>
        {cancelada ? (
          <Alert variant="destructive" className="mt-4">
            <AlertTitle>Cita cancelada</AlertTitle>
            <AlertDescription>
              Esta cita fue cancelada. Si necesitas agendar de nuevo, vuelve a
              reservar en este negocio.
            </AlertDescription>
          </Alert>
        ) : null}
      </section>

      <section
        className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#dcece5] sm:p-5"
        aria-label="Detalles de la cita"
      >
        <dl className="divide-y divide-[#dcece5]">
          <div className="flex flex-col gap-0.5 py-3 first:pt-0">
            <dt className="text-xs text-[#41635b]">Servicio</dt>
            <dd className="break-words text-sm font-medium">
              {cita.servicio.nombre}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 py-3">
            <dt className="text-xs text-[#41635b]">Profesional</dt>
            <dd className="break-words text-sm font-medium">
              {cita.profesional}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 py-3">
            <dt className="text-xs text-[#41635b]">Fecha y hora</dt>
            <dd className="text-sm font-medium first-letter:uppercase">
              {formatearRangoHorarioBogota(
                new Date(cita.inicio),
                new Date(cita.fin),
              )}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 py-3">
            <dt className="text-xs text-[#41635b]">Duración</dt>
            <dd className="text-sm font-medium">
              {descripcionDuracion(cita.servicio.duracionMin)}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 py-3">
            <dt className="text-xs text-[#41635b]">Precio</dt>
            <dd className="text-sm font-medium">
              {formatearPrecioCop(
                precioCentavosACop(cita.servicio.precioCentavos),
              )}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 py-3 last:pb-0">
            <dt className="text-xs text-[#41635b]">Estado</dt>
            <dd className="text-sm font-medium">
              {ETIQUETA_ESTADO_CITA[cita.estado]}
            </dd>
          </div>
        </dl>
      </section>

      <div className="flex flex-col gap-2">
        <a
          href={`/api/citas/${tokenNormalizado}/calendario`}
          className={cn(
            buttonVariants({ variant: "default", size: "lg" }),
            "w-full",
          )}
        >
          Agregar al calendario (.ics)
        </a>
        {confirmada ? (
          <Link
            href={`/${cita.negocio.slug}/cita/${tokenNormalizado}`}
            className={cn(
              buttonVariants({ variant: "outline", size: "lg" }),
              "w-full",
            )}
          >
            Cancelar o cambiar la hora
          </Link>
        ) : null}
        <Link
          href={`/${cita.negocio.slug}/reservar`}
          className={cn(
            buttonVariants({ variant: "outline", size: "lg" }),
            "w-full",
          )}
        >
          Reservar otra cita
        </Link>
        <Link
          href={`/${cita.negocio.slug}`}
          className="inline-flex min-h-11 items-center justify-center text-sm font-medium text-[#087c60] underline-offset-4 hover:underline"
        >
          Volver al negocio
        </Link>
      </div>
    </div>
  );
}
