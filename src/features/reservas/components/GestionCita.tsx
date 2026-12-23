"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  fechaLocalBogota,
  fechaUtcAInputLocalBogota,
  formatearFechaLocalLegible,
  formatearRangoHorarioBogota,
  sumarDiasFechaLocal,
} from "@/lib/fechas";
import { useDisponibilidad } from "../hooks/useDisponibilidad";
import type { EstadoCitaPublica, HuecoPublico } from "../types";

const DIAS_CONSULTA = 14;
const OPCION =
  "min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium transition-colors hover:bg-muted focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

interface GestionCitaProps {
  slug: string;
  token: string;
  servicioId: string;
  miembroId: string;
  profesional: string;
  estado: EstadoCitaPublica;
  gestionable: boolean;
}

type Paso = "inicio" | "cancelar" | "hora" | "resumen";

function horaDesdeIso(iso: string): string {
  return fechaUtcAInputLocalBogota(new Date(iso)).slice(11);
}

export function GestionCita({
  slug,
  token,
  servicioId,
  miembroId,
  profesional,
  estado,
  gestionable,
}: GestionCitaProps) {
  const router = useRouter();
  const [paso, setPaso] = useState<Paso>("inicio");
  const [todoElEquipo, setTodoElEquipo] = useState(false);
  const [fecha, setFecha] = useState<string | null>(null);
  const [hueco, setHueco] = useState<HuecoPublico | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [rango] = useState(() => {
    const desde = fechaLocalBogota(new Date());
    return {
      desde,
      hasta: sumarDiasFechaLocal(desde, DIAS_CONSULTA) ?? desde,
    };
  });

  const disponibilidad = useDisponibilidad(
    {
      slug,
      servicioId,
      miembroId: todoElEquipo ? null : miembroId,
      ...rango,
    },
    paso === "hora",
  );
  const dias = disponibilidad.data?.dias ?? [];
  const dia = dias.find((item) => item.fecha === fecha) ?? null;

  function irA(destino: Paso) {
    setError(null);
    setExito(null);
    setPaso(destino);
  }

  async function enviar(cuerpo: Record<string, unknown>, mensaje: string) {
    if (enviando) {
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const respuesta = await fetch(
        `/api/publico/${encodeURIComponent(slug)}/gestion`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, ...cuerpo }),
        },
      );
      const datos = (await respuesta.json()) as {
        ok: boolean;
        mensaje?: string;
      };
      if (datos.ok) {
        setExito(mensaje);
        setHueco(null);
        setFecha(null);
        setPaso("inicio");
        router.refresh();
        return;
      }
      setError(datos.mensaje ?? "No pudimos guardar el cambio.");
      if (cuerpo.accion === "reprogramar") {
        setHueco(null);
        setPaso("hora");
        void disponibilidad.refetch();
      }
    } catch {
      setError(
        "No pudimos guardar el cambio. Revisa tu conexión e inténtalo de nuevo.",
      );
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="flex flex-col gap-4" aria-label="Opciones de tu cita">
      {exito ? (
        <Alert role="status">
          <AlertTitle>Listo</AlertTitle>
          <AlertDescription>{exito}</AlertDescription>
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>No se guardó el cambio</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {!gestionable ? (
        <>
          <p className="text-sm text-[#41635b]">
            {estado === "cancelada"
              ? "Esta cita está cancelada."
              : "Esta cita ya no se puede cambiar en línea."}
          </p>
          <Link
            href={`/${slug}/reservar`}
            className={buttonVariants({ size: "lg" })}
          >
            Reservar otra cita
          </Link>
        </>
      ) : null}

      {gestionable && paso === "inicio" ? (
        <div className="flex flex-col gap-2">
          <Button type="button" size="lg" onClick={() => irA("hora")}>
            Cambiar la hora
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            onClick={() => irA("cancelar")}
          >
            Cancelar la cita
          </Button>
        </div>
      ) : null}

      {gestionable && paso === "cancelar" ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">¿Cancelar esta cita?</h2>
          <p className="text-sm text-[#41635b]">
            El horario quedará libre para otra persona y no podrás recuperarlo
            desde aquí.
          </p>
          <Button
            type="button"
            size="lg"
            variant="destructive"
            disabled={enviando}
            onClick={() =>
              void enviar(
                { accion: "cancelar" },
                "Tu cita quedó cancelada y le avisamos al negocio.",
              )
            }
          >
            {enviando ? "Cancelando…" : "Sí, cancelar la cita"}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            disabled={enviando}
            onClick={() => irA("inicio")}
          >
            Conservar la cita
          </Button>
        </div>
      ) : null}

      {gestionable && paso === "hora" ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">
            {dia ? "Elige la nueva hora" : "Elige el nuevo día"}
          </h2>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-5 accent-[#087c60]"
              checked={todoElEquipo}
              onChange={(evento) => {
                setTodoElEquipo(evento.target.checked);
                setFecha(null);
              }}
            />
            Ver horas de todo el equipo, no solo de {profesional}
          </label>
          {disponibilidad.isPending ? (
            <p role="status" className="text-sm text-[#41635b]">
              Cargando horarios…
            </p>
          ) : disponibilidad.isError ? (
            <Alert variant="destructive">
              <AlertTitle>No pudimos cargar los horarios</AlertTitle>
              <AlertDescription>
                {disponibilidad.error.message}
              </AlertDescription>
            </Alert>
          ) : dia ? (
            <>
              <p className="text-sm text-[#41635b] first-letter:uppercase">
                {formatearFechaLocalLegible(dia.fecha)}
              </p>
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {dia.huecos.map((item) => (
                  <li key={item.inicio}>
                    <button
                      type="button"
                      className={OPCION}
                      onClick={() => {
                        setHueco(item);
                        irA("resumen");
                      }}
                    >
                      {horaDesdeIso(item.inicio)}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : dias.length === 0 ? (
            <p className="text-sm text-[#41635b]">
              No hay horas libres en los próximos {DIAS_CONSULTA} días.
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {dias.map((item) => (
                <li key={item.fecha}>
                  <button
                    type="button"
                    className={`${OPCION} text-left first-letter:uppercase`}
                    onClick={() => setFecha(item.fecha)}
                  >
                    {formatearFechaLocalLegible(item.fecha)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button
            type="button"
            size="lg"
            variant="outline"
            onClick={() => (dia ? setFecha(null) : irA("inicio"))}
          >
            Volver
          </Button>
        </div>
      ) : null}

      {gestionable && paso === "resumen" && hueco ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Confirma la nueva hora</h2>
          <p className="text-sm font-medium">
            {formatearRangoHorarioBogota(
              new Date(hueco.inicio),
              new Date(hueco.fin),
            )}
          </p>
          {hueco.miembroId === miembroId ? null : (
            <p className="text-sm text-[#41635b]">
              Te atenderá otra persona del equipo.
            </p>
          )}
          <Button
            type="button"
            size="lg"
            disabled={enviando}
            onClick={() =>
              void enviar(
                {
                  accion: "reprogramar",
                  inicio: hueco.inicio,
                  miembroId: hueco.miembroId,
                },
                "Tu cita cambió de hora y le avisamos al negocio.",
              )
            }
          >
            {enviando ? "Guardando…" : "Cambiar mi cita"}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            disabled={enviando}
            onClick={() => irA("hora")}
          >
            Elegir otra hora
          </Button>
        </div>
      ) : null}
    </section>
  );
}
