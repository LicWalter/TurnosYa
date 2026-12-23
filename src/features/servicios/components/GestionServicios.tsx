"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { cambiarEstadoServicio } from "@/features/servicios/actions";
import {
  formatearPrecioCop,
  precioCentavosACop,
} from "@/features/servicios/precio";
import type { Servicio } from "@/features/servicios/types";
import { ServicioFormulario } from "./ServicioFormulario";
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
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

interface GestionServiciosProps {
  serviciosIniciales: Servicio[];
  puedeEditar: boolean;
}

interface Aviso {
  tipo: "exito" | "error";
  texto: string;
}

function ordenarServicios(lista: readonly Servicio[]): Servicio[] {
  return [...lista].sort((a, b) => {
    if (a.activo !== b.activo) {
      return a.activo ? -1 : 1;
    }
    const porNombre = a.nombre.localeCompare(b.nombre, "es");
    return porNombre !== 0 ? porNombre : a.id.localeCompare(b.id);
  });
}

export function GestionServicios({
  serviciosIniciales,
  puedeEditar,
}: GestionServiciosProps) {
  const [servicios, setServicios] = useState<Servicio[]>(() =>
    ordenarServicios(serviciosIniciales),
  );
  const [hojaAbierta, setHojaAbierta] = useState(false);
  const [servicioEdicion, setServicioEdicion] = useState<Servicio | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [actualizandoId, setActualizandoId] = useState<string | null>(null);

  function abrirNuevo() {
    setServicioEdicion(null);
    setHojaAbierta(true);
  }

  function abrirEdicion(servicio: Servicio) {
    setServicioEdicion(servicio);
    setHojaAbierta(true);
  }

  function cerrarHoja() {
    setHojaAbierta(false);
    setServicioEdicion(null);
  }

  function manejarGuardado(servicio: Servicio, esNuevo: boolean) {
    setServicios((actuales) =>
      ordenarServicios(
        esNuevo
          ? [...actuales, servicio]
          : actuales.map((item) => (item.id === servicio.id ? servicio : item)),
      ),
    );
    setAviso({
      tipo: "exito",
      texto: esNuevo
        ? "Servicio creado. Ya aparece en tu lista."
        : "Cambios guardados.",
    });
    cerrarHoja();
  }

  async function manejarCambioEstado(servicio: Servicio, activo: boolean) {
    setAviso(null);
    setActualizandoId(servicio.id);
    const resultado = await cambiarEstadoServicio({
      id: servicio.id,
      activo,
    });
    setActualizandoId(null);

    if (!resultado.ok) {
      setAviso({ tipo: "error", texto: resultado.mensaje });
      return;
    }

    setServicios((actuales) =>
      ordenarServicios(
        actuales.map((item) =>
          item.id === resultado.servicio.id ? resultado.servicio : item,
        ),
      ),
    );
    setAviso({
      tipo: "exito",
      texto: resultado.servicio.activo
        ? "Servicio activado. Volverá a estar disponible para reservar."
        : "Servicio desactivado. No aparecerá para reservar.",
    });
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Servicios</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Define los servicios que ofreces, con su duración y precio en pesos
            colombianos.
          </p>
        </div>
        {puedeEditar ? (
          <Button
            type="button"
            className="min-h-11 gap-1.5"
            onClick={abrirNuevo}
          >
            <Plus className="size-4" aria-hidden="true" />
            Nuevo servicio
          </Button>
        ) : null}
      </div>

      {!puedeEditar ? (
        <Alert>
          <AlertTitle>Vista de solo lectura</AlertTitle>
          <AlertDescription>
            Solo el dueño del negocio puede crear, editar o activar servicios.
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

      {servicios.length === 0 ? (
        <Card className="border-dashed border-border bg-background/70">
          <CardHeader>
            <CardTitle>
              <h2 className="text-base font-semibold">
                {puedeEditar
                  ? "Aún no tienes servicios"
                  : "Este negocio aún no tiene servicios"}
              </h2>
            </CardTitle>
            <CardDescription>
              {puedeEditar
                ? "Crea tu primer servicio con la duración y el precio que quieres mostrar a tus clientes."
                : "Cuando el dueño cree servicios, aparecerán aquí."}
            </CardDescription>
          </CardHeader>
          {puedeEditar ? (
            <CardContent>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 gap-1.5"
                onClick={abrirNuevo}
              >
                <Plus className="size-4" aria-hidden="true" />
                Crear primer servicio
              </Button>
            </CardContent>
          ) : null}
        </Card>
      ) : (
        <ul
          aria-label="Servicios del negocio"
          className="grid gap-3"
          data-testid="lista-servicios"
        >
          {servicios.map((servicio) => {
            const activo = servicio.activo;
            const actualizando = actualizandoId === servicio.id;
            const precio = formatearPrecioCop(
              precioCentavosACop(servicio.precioCentavos),
            );

            return (
              <li key={servicio.id} data-testid="servicio">
                <Card>
                  <CardHeader className="gap-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold break-words">
                          {servicio.nombre}
                        </h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {servicio.duracionMin} min
                          <span aria-hidden="true"> · </span>
                          {precio}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium",
                          activo
                            ? "bg-[#087c60]/10 text-[#075c47]"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {activo ? "Activo" : "Inactivo"}
                      </span>
                    </div>
                  </CardHeader>
                  {puedeEditar ? (
                    <CardContent className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                        <Switch
                          aria-label={`Cambiar estado de ${servicio.nombre}`}
                          checked={servicio.activo}
                          onCheckedChange={(nuevoEstado) => {
                            void manejarCambioEstado(servicio, nuevoEstado);
                          }}
                          disabled={actualizando}
                          className="after:-inset-x-3.5 after:-inset-y-3.5"
                        />
                        <span>
                          {actualizando
                            ? "Actualizando."
                            : "Disponible para reservas"}
                        </span>
                      </label>
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 gap-1.5"
                        onClick={() => abrirEdicion(servicio)}
                        disabled={actualizando}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                        Editar
                      </Button>
                    </CardContent>
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet
        open={hojaAbierta}
        onOpenChange={(abierto) => {
          if (!abierto) {
            cerrarHoja();
          } else {
            setHojaAbierta(true);
          }
        }}
      >
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader>
            <SheetTitle>
              {servicioEdicion ? "Editar servicio" : "Nuevo servicio"}
            </SheetTitle>
            <SheetDescription>
              {servicioEdicion
                ? "Actualiza los datos del servicio. Las citas ya creadas conservan su precio y duración originales."
                : "Completa los datos del servicio que quieres ofrecer."}
            </SheetDescription>
          </SheetHeader>
          {hojaAbierta ? (
            <ServicioFormulario
              key={servicioEdicion?.id ?? "nuevo"}
              servicio={servicioEdicion}
              onGuardado={manejarGuardado}
              onCancelar={cerrarHoja}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
