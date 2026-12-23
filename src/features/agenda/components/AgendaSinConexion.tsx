"use client";

import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatearFechaHoraBogota } from "@/lib/fechas";
import { leerCopiaAgenda, type CopiaAgenda } from "@/lib/offline/agendaCache";
import { cn } from "@/lib/utils";
import { rutaInternaSegura } from "@/lib/validaciones";
import { CLASE_ESTADO_AGENDA, ETIQUETA_ESTADO_AGENDA } from "../estado";
import { formatearFechaLargaLocal } from "../fechas";

const hora = (instante: string) =>
  formatearFechaHoraBogota(new Date(instante)).slice(-5);

/** Página que muestra el service worker cuando no hay red. Solo lectura. */
export function AgendaSinConexion() {
  const [estado, setEstado] = useState<{
    copia: CopiaAgenda | null;
    volver: string;
  } | null>(null);

  useEffect(() => {
    // El almacenamiento solo existe en el navegador: se lee tras hidratar.
    const copia = leerCopiaAgenda(new Date());
    const desde = new URLSearchParams(window.location.search).get("desde");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEstado({
      copia,
      volver: rutaInternaSegura(desde ?? undefined, copia ? "/agenda" : "/"),
    });
  }, []);

  const copia = estado?.copia ?? null;
  return (
    <div className="grid gap-5">
      <header className="grid gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <WifiOff className="size-6 shrink-0" aria-hidden="true" />
          Sin conexión
        </h1>
        {copia ? (
          <p className="text-sm text-muted-foreground">
            Agenda de {copia.negocio}, guardada a las {hora(copia.guardadaEn)}.
            Puede haber cambios desde entonces. Para actualizar una cita
            necesitas internet.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Esta página necesita internet. Revisa tu conexión y vuelve a
            intentarlo.
          </p>
        )}
      </header>

      {copia ? (
        <section className="grid gap-3" aria-labelledby="agenda-guardada">
          <h2 id="agenda-guardada" className="font-semibold">
            Hoy · {formatearFechaLargaLocal(copia.fecha)}
          </h2>
          {copia.citas.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No había citas para hoy.
            </p>
          ) : (
            <ul className="grid gap-3">
              {copia.citas.map((cita) => (
                <li
                  key={`${cita.inicio}-${cita.profesional}-${cita.estado}-${cita.cliente}`}
                  className="grid gap-1 rounded-xl border border-border bg-background p-4 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base font-semibold">
                      {hora(cita.inicio)} a {hora(cita.fin)}
                    </span>
                    <span
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs font-medium",
                        CLASE_ESTADO_AGENDA[cita.estado],
                      )}
                    >
                      {ETIQUETA_ESTADO_AGENDA[cita.estado]}
                    </span>
                  </div>
                  <p className="break-words">
                    {cita.servicio} con {cita.profesional}
                  </p>
                  {cita.cliente ? (
                    <p className="font-medium break-words">{cita.cliente}</p>
                  ) : null}
                  {cita.telefono ? (
                    <a
                      href={`tel:${cita.telefono}`}
                      className="inline-flex min-h-11 items-center justify-self-start underline underline-offset-4"
                    >
                      Llamar al {cita.telefono}
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* Enlace normal: debe volver a pasar por la red. */}
      <a
        href={estado?.volver ?? "/"}
        className={cn(buttonVariants(), "min-h-11 justify-self-start px-4")}
      >
        Volver a intentar
      </a>
    </div>
  );
}
