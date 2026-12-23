import { Clock3, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  precioCentavosACop,
  formatearPrecioCop,
} from "@/features/servicios/precio";
import { cn } from "@/lib/utils";
import { CLASE_ESTADO_AGENDA, ETIQUETA_ESTADO_AGENDA } from "../estado";
import { rangoHorarioCita } from "../fechas";
import type { CitaAgenda } from "../types";

interface TarjetaCitaProps {
  cita: CitaAgenda;
  rol: "owner" | "staff";
  pendiente: boolean;
  bloqueado?: boolean;
  onVerDetalle: (citaId: string) => void;
  onMarcarAtendida: (cita: CitaAgenda) => void;
}

export function TarjetaCita({
  cita,
  rol,
  pendiente,
  bloqueado = false,
  onVerDetalle,
  onMarcarAtendida,
}: TarjetaCitaProps) {
  const precioVisible =
    cita.estado === "atendida" && cita.precioFinalCentavos !== null
      ? cita.precioFinalCentavos
      : cita.precioCentavos;

  return (
    <Card
      data-testid={`cita-${cita.id}`}
      data-estado={cita.estado}
      className={cn(
        "min-w-0",
        cita.estado === "cancelada" && "opacity-75",
        cita.estado === "atendida" && "border-sky-200",
      )}
    >
      <CardContent className="grid gap-3">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Clock3 className="size-4 shrink-0" aria-hidden="true" />
              <span data-testid={`horario-cita-${cita.id}`}>
                {rangoHorarioCita(cita)}
              </span>
            </p>
            <p className="mt-1 text-sm font-medium break-words">
              {cita.servicioNombre}
            </p>
          </div>
          <span
            data-testid={`estado-cita-${cita.id}`}
            className={cn(
              "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium",
              CLASE_ESTADO_AGENDA[cita.estado],
            )}
          >
            {ETIQUETA_ESTADO_AGENDA[cita.estado]}
          </span>
        </div>

        <div className="grid gap-1 text-sm text-muted-foreground">
          <p className="flex items-start gap-1.5 break-words">
            <UserRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              {cita.profesionalNombre}
              {rol === "owner" && cita.clienteNombre
                ? ` · ${cita.clienteNombre}`
                : ""}
            </span>
          </p>
          <p className="text-xs break-words">
            {cita.duracionMin} min ·{" "}
            {cita.estado === "atendida" && cita.precioFinalCentavos !== null
              ? "Precio final: "
              : "Precio: "}
            {formatearPrecioCop(precioCentavosACop(precioVisible))}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            data-testid={`ver-detalle-${cita.id}`}
            disabled={bloqueado}
            onClick={() => onVerDetalle(cita.id)}
          >
            Ver detalle
          </Button>
          {cita.estado === "confirmada" ? (
            <Button
              type="button"
              className="min-h-11 bg-[#087c60] text-white hover:bg-[#066a52]"
              data-testid={`marcar-atendida-${cita.id}`}
              disabled={pendiente || bloqueado}
              onClick={() => onMarcarAtendida(cita)}
            >
              {pendiente ? "Guardando…" : "Marcar atendida"}
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
