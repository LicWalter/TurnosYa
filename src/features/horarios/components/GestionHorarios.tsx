"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { eliminarBloqueo, eliminarTramo } from "@/features/horarios/actions";
import {
  DIAS_SEMANA,
  nombreDiaSemana,
  ordenarTramosPorDia,
} from "@/features/horarios/dias";
import type {
  BloqueoHorario,
  ResumenHorarios,
  TramoHorario,
} from "@/features/horarios/types";
import { formatearRangoHorarioBogota } from "@/lib/fechas";
import { BloqueoFormulario } from "./BloqueoFormulario";
import { TramoFormulario } from "./TramoFormulario";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

interface GestionHorariosProps {
  resumenInicial: ResumenHorarios;
}

interface Aviso {
  tipo: "exito" | "error";
  texto: string;
}

function ordenarBloqueos(
  bloqueos: readonly BloqueoHorario[],
): BloqueoHorario[] {
  return [...bloqueos].sort(
    (a, b) =>
      a.inicio.getTime() - b.inicio.getTime() || a.id.localeCompare(b.id),
  );
}

export function GestionHorarios({ resumenInicial }: GestionHorariosProps) {
  const { miembro, puedeEditar } = resumenInicial;
  const [tramos, setTramos] = useState<TramoHorario[]>(() =>
    ordenarTramosPorDia(resumenInicial.tramos),
  );
  const [bloqueos, setBloqueos] = useState<BloqueoHorario[]>(() =>
    ordenarBloqueos(resumenInicial.bloqueos),
  );
  const [diaTramo, setDiaTramo] = useState<number | null>(null);
  const [hojaBloqueo, setHojaBloqueo] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

  function manejarTramoGuardado(tramo: TramoHorario) {
    setTramos((actuales) =>
      ordenarTramosPorDia([
        ...actuales.filter((item) => item.id !== tramo.id),
        tramo,
      ]),
    );
    setAviso({ tipo: "exito", texto: "Tramo agregado." });
    setDiaTramo(null);
  }

  function manejarBloqueoGuardado(bloqueo: BloqueoHorario) {
    setBloqueos((actuales) =>
      ordenarBloqueos([
        ...actuales.filter((item) => item.id !== bloqueo.id),
        bloqueo,
      ]),
    );
    setAviso({ tipo: "exito", texto: "Bloqueo agregado." });
    setHojaBloqueo(false);
  }

  async function manejarEliminarTramo(tramo: TramoHorario) {
    setAviso(null);
    setEliminandoId(tramo.id);
    const resultado = await eliminarTramo({ id: tramo.id });
    setEliminandoId(null);

    if (!resultado.ok) {
      setAviso({ tipo: "error", texto: resultado.mensaje });
      return;
    }

    setTramos((actuales) => actuales.filter((item) => item.id !== tramo.id));
    setAviso({ tipo: "exito", texto: "Tramo eliminado." });
  }

  async function manejarEliminarBloqueo(bloqueo: BloqueoHorario) {
    setAviso(null);
    setEliminandoId(bloqueo.id);
    const resultado = await eliminarBloqueo({ id: bloqueo.id });
    setEliminandoId(null);

    if (!resultado.ok) {
      setAviso({ tipo: "error", texto: resultado.mensaje });
      return;
    }

    setBloqueos((actuales) =>
      actuales.filter((item) => item.id !== bloqueo.id),
    );
    setAviso({ tipo: "exito", texto: "Bloqueo eliminado." });
  }

  return (
    <div className="grid gap-5">
      <div className="min-w-0">
        <Link
          href="/equipo"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Volver a Equipo
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          Horarios y bloqueos
        </h1>
        <p className="mt-1 text-sm break-words text-muted-foreground">
          {miembro.nombre}: configura sus tramos semanales por día y sus
          bloqueos o descansos.
        </p>
      </div>

      {!puedeEditar ? (
        <Alert>
          <AlertTitle>Vista de solo lectura</AlertTitle>
          <AlertDescription>
            Solo el dueño del negocio puede agregar o eliminar horarios y
            bloqueos del equipo.
          </AlertDescription>
        </Alert>
      ) : null}

      {aviso ? (
        aviso.tipo === "exito" ? (
          <Alert role="status" aria-live="polite">
            <AlertTitle>Listo</AlertTitle>
            <AlertDescription>{aviso.texto}</AlertDescription>
          </Alert>
        ) : (
          <Alert variant="destructive">
            <AlertTitle>No pudimos completar la acción</AlertTitle>
            <AlertDescription>{aviso.texto}</AlertDescription>
          </Alert>
        )
      ) : null}

      <section aria-labelledby="titulo-horario-semanal" className="grid gap-3">
        <div className="min-w-0">
          <h2 id="titulo-horario-semanal" className="text-lg font-semibold">
            Horario semanal
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Horas en hora local de Colombia. Puedes agregar varios tramos en un
            mismo día, siempre que no se solapen.
          </p>
        </div>

        <ul
          aria-label="Días de la semana"
          className="grid gap-3"
          data-testid="lista-dias"
        >
          {DIAS_SEMANA.map((dia) => {
            const delDia = tramos.filter(
              (tramo) => tramo.diaSemana === dia.valor,
            );
            return (
              <li key={dia.valor} data-testid={`dia-${dia.valor}`}>
                <Card>
                  <CardHeader className="gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold">{dia.nombre}</h3>
                      {puedeEditar ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 gap-1.5"
                          onClick={() => {
                            setAviso(null);
                            setDiaTramo(dia.valor);
                          }}
                        >
                          <Plus className="size-4" aria-hidden="true" />
                          Agregar tramo
                        </Button>
                      ) : null}
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-2">
                    {delDia.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        Sin tramos configurados.
                      </p>
                    ) : (
                      <ul
                        aria-label={`Tramos de ${dia.nombre}`}
                        className="grid gap-2"
                      >
                        {delDia.map((tramo) => {
                          const eliminando = eliminandoId === tramo.id;
                          return (
                            <li
                              key={tramo.id}
                              data-testid="tramo"
                              className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-1.5"
                            >
                              <span className="text-sm font-medium">
                                {tramo.horaInicio} a {tramo.horaFin}
                              </span>
                              {puedeEditar ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  className="min-h-11 gap-1.5 text-destructive"
                                  aria-label={`Eliminar tramo de ${tramo.horaInicio} a ${tramo.horaFin}`}
                                  onClick={() => {
                                    void manejarEliminarTramo(tramo);
                                  }}
                                  disabled={eliminando}
                                >
                                  <Trash2
                                    className="size-4"
                                    aria-hidden="true"
                                  />
                                  {eliminando ? "Eliminando." : "Eliminar"}
                                </Button>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="titulo-bloqueos" className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="titulo-bloqueos" className="text-lg font-semibold">
              Bloqueos y descansos
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Fechas y horas en que este profesional no atenderá. Se guardan
              como instantes UTC y se muestran en hora de Colombia.
            </p>
          </div>
          {puedeEditar ? (
            <Button
              type="button"
              className="min-h-11 gap-1.5"
              onClick={() => {
                setAviso(null);
                setHojaBloqueo(true);
              }}
            >
              <Plus className="size-4" aria-hidden="true" />
              Agregar bloqueo
            </Button>
          ) : null}
        </div>

        {bloqueos.length === 0 ? (
          <Card className="border-dashed border-border bg-background/70">
            <CardHeader>
              <CardTitle>
                <h3 className="text-base font-semibold">Sin bloqueos</h3>
              </CardTitle>
              <CardDescription>
                {puedeEditar
                  ? "Agrega un bloqueo cuando el profesional tenga un descanso, una capacitación o no pueda atender."
                  : "El dueño del negocio aún no ha registrado bloqueos para este profesional."}
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <ul
            aria-label="Bloqueos del profesional"
            className="grid gap-3"
            data-testid="lista-bloqueos"
          >
            {bloqueos.map((bloqueo) => {
              const eliminando = eliminandoId === bloqueo.id;
              return (
                <li key={bloqueo.id} data-testid="bloqueo">
                  <Card>
                    <CardContent className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium break-words">
                          {formatearRangoHorarioBogota(
                            bloqueo.inicio,
                            bloqueo.fin,
                          )}
                        </p>
                        <p className="mt-1 text-sm break-words text-muted-foreground">
                          {bloqueo.motivo ?? "Sin motivo"}
                        </p>
                      </div>
                      {puedeEditar ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 gap-1.5"
                          onClick={() => {
                            void manejarEliminarBloqueo(bloqueo);
                          }}
                          disabled={eliminando}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                          {eliminando ? "Eliminando." : "Eliminar bloqueo"}
                        </Button>
                      ) : null}
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Sheet
        open={diaTramo !== null}
        onOpenChange={(abierto) => {
          if (!abierto) {
            setDiaTramo(null);
          }
        }}
      >
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader>
            <SheetTitle>
              {diaTramo !== null
                ? `Agregar tramo del ${nombreDiaSemana(diaTramo).toLowerCase()}`
                : "Agregar tramo"}
            </SheetTitle>
            <SheetDescription>
              Define la hora de inicio y fin en hora local de Colombia. Los
              tramos del mismo día no pueden solaparse.
            </SheetDescription>
          </SheetHeader>
          {diaTramo !== null ? (
            <TramoFormulario
              key={diaTramo}
              miembroId={miembro.id}
              diaSemana={diaTramo}
              onGuardado={manejarTramoGuardado}
              onCancelar={() => setDiaTramo(null)}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <Sheet
        open={hojaBloqueo}
        onOpenChange={(abierto) => {
          if (abierto) {
            setHojaBloqueo(true);
          } else {
            setHojaBloqueo(false);
          }
        }}
      >
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader>
            <SheetTitle>Agregar bloqueo</SheetTitle>
            <SheetDescription>
              Indica el inicio y el fin en hora local de Colombia. Se guardará
              como instante UTC y se mostrará en hora de Colombia.
            </SheetDescription>
          </SheetHeader>
          {hojaBloqueo ? (
            <BloqueoFormulario
              key="nuevo-bloqueo"
              miembroId={miembro.id}
              onGuardado={manejarBloqueoGuardado}
              onCancelar={() => setHojaBloqueo(false)}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
