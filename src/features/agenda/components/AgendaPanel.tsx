"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Link2,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import { BottomSheet } from "@/components/motion/BottomSheet";
import { FadeIn } from "@/components/motion/FadeIn";
import { StaggerItem, StaggerList } from "@/components/motion/StaggerList";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fechaLocalBogota, sumarDiasFechaLocal } from "@/lib/fechas";
import {
  construirCopiaAgenda,
  guardarCopiaAgenda,
} from "@/lib/offline/agendaCache";
import { useEnLinea } from "@/lib/offline/useEnLinea";
import { cn } from "@/lib/utils";
import {
  agruparCitasPorDia,
  calcularRangoAgenda,
  formatearDiaLocal,
  formatearFechaLargaLocal,
  formatearRangoSemana,
} from "../fechas";
import {
  ErrorCambioCita,
  useAgenda,
  useCambiarEstadoCita,
  useRealtimeAgenda,
  type EstadoCanalRealtime,
} from "../hooks/useAgenda";
import type {
  CitaAgenda,
  DatosCambioEstadoCita,
  RespuestaAgenda,
  VistaAgenda,
} from "../types";
import { DetalleCita } from "./DetalleCita";
import { TarjetaCita } from "./TarjetaCita";

export interface ContextoAgendaPanel {
  usuarioId: string;
  negocioId: string;
  rol: "owner" | "staff";
  nombreNegocio: string;
  slug: string;
}

interface AgendaPanelProps {
  agendaInicial: RespuestaAgenda;
  contextoAgenda: ContextoAgendaPanel;
  nombreUsuario: string;
}

const TEXTO_REALTIME: Record<EstadoCanalRealtime, string> = {
  conectando: "Conectando…",
  en_vivo: "En vivo",
  error: "Sin actualización en vivo",
};

export function AgendaPanel({
  agendaInicial,
  contextoAgenda,
  nombreUsuario,
}: AgendaPanelProps) {
  const { fecha, setFecha, vista, setVista, consulta } = useAgenda(
    agendaInicial,
    contextoAgenda.usuarioId,
  );
  const estadoRealtime = useRealtimeAgenda(contextoAgenda.negocioId);
  const mutacion = useCambiarEstadoCita();
  const [seleccionadaId, setSeleccionadaId] = useState<string | null>(null);
  const [mensajeError, setMensajeError] = useState<string | null>(null);

  const enLinea = useEnLinea();
  const agenda = consulta.data;
  const actualizadaEn = consulta.dataUpdatedAt;
  const { usuarioId, nombreNegocio } = contextoAgenda;
  useEffect(() => {
    const copia =
      agenda && actualizadaEn
        ? construirCopiaAgenda(agenda, nombreNegocio, new Date(actualizadaEn))
        : null;
    if (copia) {
      guardarCopiaAgenda(usuarioId, copia);
    }
  }, [agenda, actualizadaEn, usuarioId, nombreNegocio]);
  const citas = useMemo(() => agenda?.citas ?? [], [agenda?.citas]);
  const grupos = useMemo(
    () => agruparCitasPorDia(citas, agenda?.dias ?? []),
    [citas, agenda?.dias],
  );
  const citaSeleccionada: CitaAgenda | null = useMemo(
    () =>
      seleccionadaId
        ? (citas.find((cita) => cita.id === seleccionadaId) ?? null)
        : null,
    [citas, seleccionadaId],
  );

  const rangoActual = calcularRangoAgenda(fecha, vista);
  const etiquetaFecha =
    vista === "dia"
      ? formatearFechaLargaLocal(fecha)
      : formatearRangoSemana(rangoActual?.desdeLocal ?? fecha);

  function limpiarAvisos() {
    setMensajeError(null);
  }

  function cambiarFecha(nuevaFecha: string) {
    setFecha(nuevaFecha);
    setSeleccionadaId(null);
    setMensajeError(null);
  }

  function moverPeriodo(direccion: -1 | 1) {
    const dias = vista === "dia" ? 1 : 7;
    const actual = consulta.data?.fecha ?? fecha;
    const destino = sumarDiasFechaLocal(actual, direccion * dias);
    if (destino) {
      cambiarFecha(destino);
    }
  }

  function irAHoy() {
    cambiarFecha(fechaLocalBogota(new Date()));
  }

  function cambiarVista(nuevaVista: VistaAgenda) {
    if (nuevaVista === vista) {
      return;
    }
    setVista(nuevaVista);
    setSeleccionadaId(null);
    setMensajeError(null);
  }

  function aplicarCambio(datos: DatosCambioEstadoCita) {
    setMensajeError(null);
    mutacion.mutate(datos, {
      onError: (error) => {
        if (error instanceof ErrorCambioCita) {
          setMensajeError(error.resultado.mensaje);
          return;
        }
        setMensajeError(
          "No pudimos guardar el cambio. Revisa tu conexión e inténtalo de nuevo.",
        );
      },
    });
  }

  function marcarAtendida(cita: CitaAgenda) {
    aplicarCambio({ id: cita.id, estado: "atendida" });
  }

  const cargando = !agenda && consulta.isPending;
  const errorCarga = consulta.isError && !agenda;
  const pendiente = mutacion.isPending;
  const citaPendienteId = pendiente ? (mutacion.variables?.id ?? null) : null;
  const esOwner = contextoAgenda.rol === "owner";

  return (
    <div className="grid min-w-0 gap-5">
      <FadeIn testId="agenda-encabezado" className="grid min-w-0 gap-1">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">
              Hola, {nombreUsuario}
            </p>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight">
              <CalendarDays
                className="size-6 shrink-0 text-[#087c60]"
                aria-hidden="true"
              />
              Agenda
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {esOwner
                ? "Consulta las citas de tu negocio y actualiza su estado."
                : "Consulta las citas asignadas a ti y actualiza su estado."}
            </p>
          </div>
          <span
            data-testid="realtime-estado"
            data-estado={estadoRealtime}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
              estadoRealtime === "en_vivo"
                ? "border-[#087c60]/30 bg-[#087c60]/10 text-[#065f46]"
                : "border-border bg-muted text-muted-foreground",
            )}
          >
            {estadoRealtime === "en_vivo" ? (
              <Wifi className="size-3.5" aria-hidden="true" />
            ) : estadoRealtime === "conectando" ? (
              <RefreshCw
                className="size-3.5 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <WifiOff className="size-3.5" aria-hidden="true" />
            )}
            {TEXTO_REALTIME[estadoRealtime]}
          </span>
        </div>
      </FadeIn>

      <Card className="min-w-0">
        <CardContent className="grid gap-3">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Vista de la agenda"
              className="flex gap-1 rounded-lg border border-border p-1"
            >
              <Button
                type="button"
                size="sm"
                variant={vista === "dia" ? "default" : "ghost"}
                aria-pressed={vista === "dia"}
                data-testid="vista-dia"
                className="min-h-11"
                onClick={() => cambiarVista("dia")}
              >
                Día
              </Button>
              <Button
                type="button"
                size="sm"
                variant={vista === "semana" ? "default" : "ghost"}
                aria-pressed={vista === "semana"}
                data-testid="vista-semana"
                className="min-h-11"
                onClick={() => cambiarVista("semana")}
              >
                Semana
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              data-testid="fecha-hoy"
              onClick={irAHoy}
            >
              Hoy
            </Button>
          </div>

          <div className="flex min-w-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={vista === "dia" ? "Día anterior" : "Semana anterior"}
              data-testid="fecha-anterior"
              className="size-11 shrink-0"
              onClick={() => moverPeriodo(-1)}
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </Button>
            <p
              data-testid="fecha-actual"
              className="min-w-0 flex-1 text-center text-sm font-semibold break-words"
            >
              {etiquetaFecha}
            </p>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={
                vista === "dia" ? "Día siguiente" : "Semana siguiente"
              }
              data-testid="fecha-siguiente"
              className="size-11 shrink-0"
              onClick={() => moverPeriodo(1)}
            >
              <ChevronRight className="size-5" aria-hidden="true" />
            </Button>
          </div>

          <p
            aria-live="polite"
            className="text-xs text-muted-foreground"
            data-testid="agenda-actualizando"
          >
            {consulta.isFetching ? "Actualizando agenda…" : ""}
          </p>
        </CardContent>
      </Card>

      {enLinea ? null : (
        <Alert data-testid="alerta-sin-conexion">
          <AlertTitle>Sin conexión</AlertTitle>
          <AlertDescription>
            Ves la última agenda cargada. Podrás actualizar citas cuando vuelva
            internet.
          </AlertDescription>
        </Alert>
      )}

      {mensajeError ? (
        <Alert variant="destructive" data-testid="alerta-error-agenda">
          <AlertTitle>No pudimos guardar el cambio</AlertTitle>
          <AlertDescription className="grid gap-2">
            <span>{mensajeError}</span>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 justify-self-start"
              onClick={limpiarAvisos}
            >
              Cerrar aviso
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {errorCarga ? (
        <Alert variant="destructive">
          <AlertTitle>No pudimos cargar la agenda</AlertTitle>
          <AlertDescription className="grid gap-2">
            <span>
              Revisa tu conexión e inténtalo de nuevo. Tus datos siguen a salvo.
            </span>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 justify-self-start"
              onClick={() => void consulta.refetch()}
            >
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {cargando ? (
        <Card>
          <CardContent>
            <p
              role="status"
              data-testid="agenda-cargando"
              className="text-sm text-muted-foreground"
            >
              Cargando agenda…
            </p>
          </CardContent>
        </Card>
      ) : null}

      {agenda ? (
        <div className="grid min-w-0 gap-4">
          {grupos.map((grupo) => {
            const esHoy = grupo.fecha === fechaLocalBogota(new Date());
            return (
              <section
                key={grupo.fecha}
                data-testid={`grupo-dia-${grupo.fecha}`}
                aria-label={formatearDiaLocal(grupo.fecha)}
                className="grid min-w-0 gap-2"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-semibold">
                    {formatearDiaLocal(grupo.fecha)}
                    {esHoy ? (
                      <span className="ml-2 rounded-full bg-[#087c60]/10 px-2 py-0.5 text-xs font-medium text-[#065f46]">
                        Hoy
                      </span>
                    ) : null}
                  </h2>
                  <span className="text-xs text-muted-foreground">
                    {grupo.citas.length}{" "}
                    {grupo.citas.length === 1 ? "cita" : "citas"}
                  </span>
                </div>

                {grupo.citas.length === 0 ? (
                  <Card data-testid={`sin-citas-${grupo.fecha}`}>
                    <CardContent>
                      <p className="text-sm text-muted-foreground">
                        No hay citas para este día.
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  <StaggerList
                    etiqueta={`Citas de ${formatearDiaLocal(grupo.fecha)}`}
                    testId={`lista-citas-${grupo.fecha}`}
                    className="grid min-w-0 gap-3"
                  >
                    {grupo.citas.map((cita, indice) => (
                      <StaggerItem
                        key={cita.id}
                        indice={indice}
                        testId={`item-cita-${cita.id}`}
                        className="min-w-0"
                      >
                        <TarjetaCita
                          cita={cita}
                          rol={contextoAgenda.rol}
                          pendiente={citaPendienteId === cita.id}
                          bloqueado={pendiente || !enLinea}
                          onVerDetalle={setSeleccionadaId}
                          onMarcarAtendida={marcarAtendida}
                        />
                      </StaggerItem>
                    ))}
                  </StaggerList>
                )}
              </section>
            );
          })}
        </div>
      ) : null}

      <Card className="min-w-0">
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Negocio</p>
            <p className="font-medium break-words" data-testid="nombre-negocio">
              {contextoAgenda.nombreNegocio}
            </p>
          </div>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Link2 className="size-3.5 shrink-0" aria-hidden="true" />
              Enlace público
            </p>
            <p className="font-medium break-all" data-testid="slug-negocio">
              /{contextoAgenda.slug}
            </p>
          </div>
        </CardContent>
      </Card>

      <BottomSheet
        abierto={citaSeleccionada !== null}
        onCerrar={() => setSeleccionadaId(null)}
        titulo="Detalle de la cita"
        descripcion="Revisa los datos y actualiza el estado de la cita."
      >
        {citaSeleccionada ? (
          <DetalleCita
            key={citaSeleccionada.id}
            cita={citaSeleccionada}
            rol={contextoAgenda.rol}
            pendiente={citaPendienteId === citaSeleccionada.id}
            bloqueado={pendiente || !enLinea}
            mensajeError={mensajeError}
            onCambiar={aplicarCambio}
            onCerrarAviso={limpiarAvisos}
          />
        ) : null}
      </BottomSheet>
    </div>
  );
}
