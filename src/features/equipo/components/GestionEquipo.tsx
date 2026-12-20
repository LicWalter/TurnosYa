"use client";

import { useState } from "react";
import Link from "next/link";
import { Clock3, Pencil, UserPlus } from "lucide-react";
import { cancelarInvitacion } from "@/features/equipo/actions";
import type { MiembroEquipo, ResumenEquipo } from "@/features/equipo/types";
import { InvitacionFormulario } from "./InvitacionFormulario";
import { MiembroFormulario } from "./MiembroFormulario";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

interface GestionEquipoProps {
  resumenInicial: ResumenEquipo;
}

interface Aviso {
  tipo: "exito" | "error";
  texto: string;
}

type HojaAbierta = "invitar" | "editar" | null;

function contarProfesionalesVisibles(
  miembros: readonly MiembroEquipo[],
): number {
  return miembros.filter(
    (miembro) =>
      miembro.userId !== null && miembro.activo && miembro.esAtendible,
  ).length;
}

export function GestionEquipo({ resumenInicial }: GestionEquipoProps) {
  const [miembros, setMiembros] = useState<MiembroEquipo[]>(
    () => resumenInicial.miembros,
  );
  const [hoja, setHoja] = useState<HojaAbierta>(null);
  const [miembroEdicion, setMiembroEdicion] = useState<MiembroEquipo | null>(
    null,
  );
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [cancelandoId, setCancelandoId] = useState<string | null>(null);

  const { derechos, servicios } = resumenInicial;
  const serviciosPorId = new Map(
    servicios.map((servicio) => [servicio.id, servicio.nombre]),
  );
  const profesionales = contarProfesionalesVisibles(miembros);
  const enLimite = profesionales >= derechos.maxProfesionales;

  function abrirInvitar() {
    setMiembroEdicion(null);
    setHoja("invitar");
  }

  function abrirEdicion(miembro: MiembroEquipo) {
    setMiembroEdicion(miembro);
    setHoja("editar");
  }

  function cerrarHoja() {
    setHoja(null);
    setMiembroEdicion(null);
  }

  function manejarInvitada(miembro: MiembroEquipo, mensaje: string) {
    setMiembros((actuales) => [...actuales, miembro]);
    setAviso({ tipo: "exito", texto: mensaje });
    cerrarHoja();
  }

  function manejarGuardado(miembro: MiembroEquipo) {
    setMiembros((actuales) =>
      actuales.map((item) => (item.id === miembro.id ? miembro : item)),
    );
    setAviso({ tipo: "exito", texto: "Cambios guardados." });
    cerrarHoja();
  }

  async function manejarCancelacion(miembro: MiembroEquipo) {
    setAviso(null);
    setCancelandoId(miembro.id);
    const resultado = await cancelarInvitacion({ id: miembro.id });
    setCancelandoId(null);

    if (!resultado.ok) {
      setAviso({ tipo: "error", texto: resultado.mensaje });
      return;
    }

    setMiembros((actuales) =>
      actuales.filter((item) => item.id !== miembro.id),
    );
    setAviso({
      tipo: "exito",
      texto: `Invitación de ${miembro.nombre} cancelada.`,
    });
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Equipo</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Invita a tu equipo, define quién atiende citas y asigna sus
            servicios.
          </p>
        </div>
        <Button
          type="button"
          className="min-h-11 gap-1.5"
          onClick={abrirInvitar}
        >
          <UserPlus className="size-4" aria-hidden="true" />
          Invitar persona
        </Button>
      </div>

      <div className="grid gap-1 rounded-xl border border-border bg-background px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">Plan {derechos.etiqueta}</span>
          <span
            data-testid="uso-profesionales"
            className={cn(
              "rounded-full px-2.5 py-1 text-xs font-medium",
              enLimite
                ? "bg-amber-500/15 text-amber-900 dark:text-amber-100"
                : "bg-[#087c60]/10 text-[#075c47] dark:text-[#8fe0c8]",
            )}
          >
            {profesionales} de {derechos.maxProfesionales}{" "}
            {derechos.maxProfesionales === 1
              ? "profesional activo"
              : "profesionales activos"}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {enLimite
            ? "Alcanzaste el límite de profesionales de tu plan. Desmarca “Atiende citas” a alguien que no atienda o mejora tu plan para invitar a más personas."
            : "Solo los miembros activos que atienden citas ocupan un cupo de profesional. El dueño también ocupa cupo si atiende citas."}
        </p>
      </div>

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

      {miembros.length === 0 ? (
        <Card className="border-dashed border-border bg-background/70">
          <CardHeader>
            <h2 className="text-base font-semibold">Aún no hay miembros</h2>
            <p className="text-sm text-muted-foreground">
              Invita a tu primera persona para que atienda citas contigo.
            </p>
          </CardHeader>
        </Card>
      ) : (
        <ul
          aria-label="Miembros del equipo"
          className="grid gap-3"
          data-testid="lista-equipo"
        >
          {miembros.map((miembro) => {
            const pendiente = miembro.estadoInvitacion === "pendiente";
            const nombresServicios = miembro.servicioIds
              .map((id) => serviciosPorId.get(id))
              .filter((nombre): nombre is string => Boolean(nombre));
            const cancelando = cancelandoId === miembro.id;

            return (
              <li key={miembro.id} data-testid="miembro">
                <Card>
                  <CardHeader className="gap-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold break-words">
                          {miembro.nombre}
                        </h2>
                        <p className="mt-1 text-sm break-all text-muted-foreground">
                          {miembro.correo ?? "Sin correo registrado"}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                          {miembro.rol === "owner" ? "Dueño" : "Profesional"}
                        </span>
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium",
                            pendiente
                              ? "bg-amber-500/15 text-amber-900 dark:text-amber-100"
                              : miembro.activo
                                ? "bg-[#087c60]/10 text-[#075c47] dark:text-[#8fe0c8]"
                                : "bg-muted text-muted-foreground",
                          )}
                        >
                          {pendiente
                            ? "Invitación pendiente"
                            : miembro.activo
                              ? "Activo"
                              : "Inactivo"}
                        </span>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-3">
                    <dl className="grid gap-1 text-sm">
                      <div className="flex flex-wrap gap-x-2">
                        <dt className="text-muted-foreground">
                          Atiende citas:
                        </dt>
                        <dd>
                          {pendiente
                            ? miembro.esAtendible
                              ? "Sí, al aceptar"
                              : "No"
                            : miembro.esAtendible
                              ? "Sí"
                              : "No"}
                        </dd>
                      </div>
                      <div className="flex flex-wrap gap-x-2">
                        <dt className="text-muted-foreground">Servicios:</dt>
                        <dd className="min-w-0 break-words">
                          {pendiente
                            ? "Se asignan después de aceptar"
                            : nombresServicios.length > 0
                              ? nombresServicios.join(", ")
                              : "Sin servicios asignados"}
                        </dd>
                      </div>
                    </dl>

                    {pendiente ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">
                          Le enviamos un enlace al correo para crear su
                          contraseña y aceptar la invitación.
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          onClick={() => {
                            void manejarCancelacion(miembro);
                          }}
                          disabled={cancelando}
                        >
                          {cancelando ? "Cancelando." : "Cancelar invitación"}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap justify-end gap-2">
                        <Link
                          href={`/equipo/${miembro.id}/horarios`}
                          className={cn(
                            buttonVariants({ variant: "outline" }),
                            "min-h-11 gap-1.5",
                          )}
                        >
                          <Clock3 className="size-4" aria-hidden="true" />
                          Horarios y bloqueos
                        </Link>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 gap-1.5"
                          onClick={() => abrirEdicion(miembro)}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                          Editar
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet
        open={hoja === "invitar"}
        onOpenChange={(abierto) => {
          if (!abierto) {
            cerrarHoja();
          }
        }}
      >
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader>
            <SheetTitle>Invitar persona</SheetTitle>
            <SheetDescription>
              Le enviaremos un enlace al correo para crear su contraseña y
              aceptar la invitación como profesional del negocio.
            </SheetDescription>
          </SheetHeader>
          {hoja === "invitar" ? (
            <InvitacionFormulario
              onInvitada={manejarInvitada}
              onCancelar={cerrarHoja}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <Sheet
        open={hoja === "editar"}
        onOpenChange={(abierto) => {
          if (!abierto) {
            cerrarHoja();
          }
        }}
      >
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader>
            <SheetTitle>Editar miembro</SheetTitle>
            <SheetDescription>
              Actualiza su nombre, si está activo, si atiende citas y qué
              servicios puede atender.
            </SheetDescription>
          </SheetHeader>
          {hoja === "editar" && miembroEdicion ? (
            <MiembroFormulario
              key={miembroEdicion.id}
              miembro={miembroEdicion}
              servicios={servicios}
              onGuardado={manejarGuardado}
              onCancelar={cerrarHoja}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
