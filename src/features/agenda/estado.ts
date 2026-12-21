import type { CitaAgenda, EstadoCita } from "./types";

/**
 * Reglas de estado de una cita en la agenda.
 *
 * Una cita nace `confirmada`. Desde `confirmada` solo se puede pasar a
 * `atendida`, `no_asistio` o `cancelada`. Una cita cerrada (cualquiera de esos
 * tres estados) no puede cambiar a otro estado; repetir el mismo estado es un
 * no-op valido (por ejemplo, para ajustar el precio final de una cita ya
 * atendida).
 */
export function esTransicionValida(
  actual: EstadoCita,
  nuevo: EstadoCita,
): boolean {
  if (actual === nuevo) {
    return true;
  }
  if (actual !== "confirmada") {
    return false;
  }
  return (
    nuevo === "atendida" || nuevo === "no_asistio" || nuevo === "cancelada"
  );
}

export function esCitaCerrada(estado: EstadoCita): boolean {
  return estado !== "confirmada";
}

export const ETIQUETA_ESTADO_AGENDA: Record<EstadoCita, string> = {
  confirmada: "Confirmada",
  cancelada: "Cancelada",
  atendida: "Atendida",
  no_asistio: "No asistió",
};

export const CLASE_ESTADO_AGENDA: Record<EstadoCita, string> = {
  confirmada: "border-[#087c60]/30 bg-[#087c60]/10 text-[#065f46]",
  atendida: "border-sky-300 bg-sky-50 text-sky-900",
  no_asistio: "border-amber-300 bg-amber-50 text-amber-900",
  cancelada: "border-border bg-muted text-muted-foreground",
};

/**
 * Vista previa local de una cita mientras el servidor confirma el cambio.
 * El precio final propuesto es el del snapshot salvo que se envie un ajuste
 * explicito en pesos colombianos.
 */
export function aplicarCambioOptimista(
  cita: CitaAgenda,
  cambio: { estado: EstadoCita; precioFinalCop?: number },
): CitaAgenda {
  if (cambio.estado === "atendida") {
    const precioFinalCentavos =
      cambio.precioFinalCop !== undefined
        ? cambio.precioFinalCop * 100
        : (cita.precioFinalCentavos ?? cita.precioCentavos);
    return {
      ...cita,
      estado: "atendida",
      precioFinalCentavos,
    };
  }
  return {
    ...cita,
    estado: cambio.estado,
    precioFinalCentavos: null,
  };
}
