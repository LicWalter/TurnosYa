import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GestionCita } from "@/features/reservas/components/GestionCita";
import { obtenerCitaGestion } from "@/features/reservas/gestion";
import { ETIQUETA_ESTADO_CITA } from "@/features/reservas/types";
import { formatearRangoHorarioBogota } from "@/lib/fechas";

// La cita se lee por token en cada solicitud, sin caché compartida.
export const instant = false;

export const metadata: Metadata = {
  title: "Gestiona tu cita — TurnoYa",
  description: "Cancela tu cita o cámbiala de hora.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function PaginaGestionCita({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { slug, token } = await params;
  const cita = await obtenerCitaGestion(slug, token);
  if (!cita) {
    notFound();
  }

  const detalles = [
    ["Servicio", cita.servicio.nombre],
    ["Profesional", cita.profesional],
    [
      "Fecha y hora",
      formatearRangoHorarioBogota(new Date(cita.inicio), new Date(cita.fin)),
    ],
    ["Estado", ETIQUETA_ESTADO_CITA[cita.estado]],
  ] as const;

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#dcece5]">
        <p className="text-sm font-medium text-[#087c60]">
          {cita.negocio.nombre}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-[-0.03em]">Tu cita</h1>
        <dl className="mt-3 divide-y divide-[#dcece5]">
          {detalles.map(([etiqueta, valor]) => (
            <div key={etiqueta} className="flex flex-col gap-0.5 py-3">
              <dt className="text-xs text-[#41635b]">{etiqueta}</dt>
              <dd className="break-words text-sm font-medium">{valor}</dd>
            </div>
          ))}
        </dl>
      </section>
      <GestionCita
        slug={cita.negocio.slug}
        token={token}
        servicioId={cita.servicio.id}
        miembroId={cita.miembroId}
        profesional={cita.profesional}
        estado={cita.estado}
        gestionable={cita.gestionable}
      />
    </div>
  );
}
