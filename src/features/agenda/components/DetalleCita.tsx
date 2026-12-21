"use client";

import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PRECIO_COP_MAX } from "@/features/servicios/schemas";
import {
  formatearPrecioCop,
  precioCentavosACop,
} from "@/features/servicios/precio";
import { ETIQUETA_ESTADO_AGENDA } from "../estado";
import { formatearFechaLargaLocal, rangoHorarioCita } from "../fechas";
import { fechaLocalBogota } from "@/lib/fechas";
import type { CitaAgenda, DatosCambioEstadoCita } from "../types";

interface DetalleCitaProps {
  cita: CitaAgenda;
  rol: "owner" | "staff";
  pendiente: boolean;
  bloqueado?: boolean;
  mensajeError: string | null;
  onCambiar: (datos: DatosCambioEstadoCita) => void;
  onCerrarAviso: () => void;
}

function parsearPrecio(texto: string): number | null {
  const limpio = texto.trim();
  if (!/^\d+$/.test(limpio)) {
    return null;
  }
  const numero = Number(limpio);
  if (!Number.isSafeInteger(numero) || numero < 0 || numero > PRECIO_COP_MAX) {
    return null;
  }
  return numero;
}

export function DetalleCita({
  cita,
  rol,
  pendiente,
  bloqueado = false,
  mensajeError,
  onCambiar,
  onCerrarAviso,
}: DetalleCitaProps) {
  const deshabilitado = pendiente || bloqueado;
  const precioInicial = String(
    precioCentavosACop(cita.precioFinalCentavos ?? cita.precioCentavos),
  );
  const [precioTexto, setPrecioTexto] = useState(precioInicial);
  const [errorPrecio, setErrorPrecio] = useState<string | null>(null);
  const [confirmandoCancelacion, setConfirmandoCancelacion] = useState(false);

  const fechaLocal = fechaLocalBogota(new Date(cita.inicio));

  function manejarAtender() {
    const precio = parsearPrecio(precioTexto);
    if (precio === null) {
      setErrorPrecio(
        "Ingresa un precio final entero en pesos colombianos, sin decimales y mayor o igual a 0.",
      );
      return;
    }
    setErrorPrecio(null);
    onCambiar({ id: cita.id, estado: "atendida", precioFinalCop: precio });
  }

  function manejarGuardarPrecioFinal() {
    const precio = parsearPrecio(precioTexto);
    if (precio === null) {
      setErrorPrecio(
        "Ingresa un precio final entero en pesos colombianos, sin decimales y mayor o igual a 0.",
      );
      return;
    }
    setErrorPrecio(null);
    onCambiar({ id: cita.id, estado: "atendida", precioFinalCop: precio });
  }

  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-1 gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Fecha y hora</dt>
          <dd className="font-medium break-words">
            {formatearFechaLargaLocal(fechaLocal)} · {rangoHorarioCita(cita)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Servicio</dt>
          <dd className="font-medium break-words">
            {cita.servicioNombre} ({cita.duracionMin} min)
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Profesional</dt>
          <dd className="font-medium break-words">{cita.profesionalNombre}</dd>
        </div>
        {rol === "owner" ? (
          <div>
            <dt className="text-xs text-muted-foreground">Cliente</dt>
            <dd className="font-medium break-words">
              {cita.clienteNombre ?? "Sin nombre"}
              {cita.clienteTelefono ? (
                <span className="block text-sm font-normal text-muted-foreground">
                  {cita.clienteTelefono}
                </span>
              ) : null}
            </dd>
          </div>
        ) : null}
        <div>
          <dt className="text-xs text-muted-foreground">Estado</dt>
          <dd className="font-medium" data-testid="estado-detalle">
            {ETIQUETA_ESTADO_AGENDA[cita.estado]}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Precio del servicio</dt>
          <dd className="font-medium">
            {formatearPrecioCop(precioCentavosACop(cita.precioCentavos))}
          </dd>
        </div>
        {cita.precioFinalCentavos !== null ? (
          <div>
            <dt className="text-xs text-muted-foreground">Precio final</dt>
            <dd className="font-medium" data-testid="precio-final-detalle">
              {formatearPrecioCop(precioCentavosACop(cita.precioFinalCentavos))}
            </dd>
          </div>
        ) : null}
      </dl>

      {mensajeError ? (
        <Alert variant="destructive">
          <AlertTitle>No pudimos guardar el cambio</AlertTitle>
          <AlertDescription className="grid gap-2">
            <span>{mensajeError}</span>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 justify-self-start"
              onClick={onCerrarAviso}
            >
              Cerrar aviso
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {cita.estado === "confirmada" ? (
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor={`precio-final-${cita.id}`}>
              Precio final (COP)
            </Label>
            <Input
              id={`precio-final-${cita.id}`}
              data-testid="precio-final-input"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={precioTexto}
              onChange={(evento) => {
                setPrecioTexto(evento.target.value);
                if (errorPrecio) {
                  setErrorPrecio(null);
                }
              }}
              aria-invalid={errorPrecio ? true : undefined}
              aria-describedby={
                errorPrecio ? `precio-final-error-${cita.id}` : undefined
              }
              disabled={deshabilitado}
            />
            <p className="text-xs text-muted-foreground">
              Se propone el precio del servicio; puedes ajustarlo antes de
              marcar la cita como atendida.
            </p>
            {errorPrecio ? (
              <p
                id={`precio-final-error-${cita.id}`}
                role="alert"
                className="text-sm text-destructive"
              >
                {errorPrecio}
              </p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Button
              type="button"
              className="min-h-11 bg-[#087c60] text-white hover:bg-[#066a52]"
              data-testid="confirmar-atendida"
              disabled={deshabilitado}
              onClick={manejarAtender}
            >
              {pendiente ? "Guardando…" : "Marcar como atendida"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              data-testid="marcar-no-asistio"
              disabled={deshabilitado}
              onClick={() => onCambiar({ id: cita.id, estado: "no_asistio" })}
            >
              No asistió
            </Button>
            {confirmandoCancelacion ? (
              <div className="grid gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                <p className="text-sm">
                  ¿Cancelar esta cita? El horario quedará libre y la cita no se
                  podrá reabrir.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    className="min-h-11"
                    data-testid="confirmar-cancelar"
                    disabled={deshabilitado}
                    onClick={() =>
                      onCambiar({ id: cita.id, estado: "cancelada" })
                    }
                  >
                    Sí, cancelar cita
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={deshabilitado}
                    onClick={() => setConfirmandoCancelacion(false)}
                  >
                    Volver
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                variant="destructive"
                className="min-h-11"
                data-testid="iniciar-cancelar"
                disabled={deshabilitado}
                onClick={() => setConfirmandoCancelacion(true)}
              >
                Cancelar cita
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {cita.estado === "atendida" ? (
        <div className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            La cita ya está atendida. Puedes ajustar el precio final si fue
            necesario.
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor={`precio-final-${cita.id}`}>
              Precio final (COP)
            </Label>
            <Input
              id={`precio-final-${cita.id}`}
              data-testid="precio-final-input"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={precioTexto}
              onChange={(evento) => {
                setPrecioTexto(evento.target.value);
                if (errorPrecio) {
                  setErrorPrecio(null);
                }
              }}
              aria-invalid={errorPrecio ? true : undefined}
              disabled={deshabilitado}
            />
            {errorPrecio ? (
              <p role="alert" className="text-sm text-destructive">
                {errorPrecio}
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            data-testid="guardar-precio-final"
            disabled={deshabilitado}
            onClick={manejarGuardarPrecioFinal}
          >
            {pendiente ? "Guardando…" : "Guardar precio final"}
          </Button>
        </div>
      ) : null}

      {cita.estado === "cancelada" || cita.estado === "no_asistio" ? (
        <p className="text-sm text-muted-foreground" data-testid="cita-cerrada">
          Esta cita está cerrada; su estado ya no se puede cambiar.
        </p>
      ) : null}
    </div>
  );
}
