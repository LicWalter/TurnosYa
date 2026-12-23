import {
  formatearPrecioCop,
  precioCentavosACop,
} from "@/features/servicios/precio";
import type { CitaHistorial } from "./types";

/** Presenta un teléfono E.164 colombiano como `+57 300 123 4567`. */
export function formatearTelefonoCliente(telefono: string): string {
  if (!/^\+57\d{10}$/.test(telefono)) {
    return telefono;
  }
  return `+57 ${telefono.slice(3, 6)} ${telefono.slice(6, 9)} ${telefono.slice(9)}`;
}

/** Texto legible con la cantidad de citas de un cliente. */
export function textoCantidadCitas(total: number): string {
  if (total === 0) {
    return "Sin citas aún";
  }
  if (total === 1) {
    return "1 cita";
  }
  return `${total} citas`;
}

/** Precio que se muestra en el historial: final si fue atendida; si no, snapshot. */
export function precioVisibleCitaHistorial(
  cita: Pick<
    CitaHistorial,
    "estado" | "precioCentavos" | "precioFinalCentavos"
  >,
): { etiqueta: string; valor: string } {
  const esFinal =
    cita.estado === "atendida" && cita.precioFinalCentavos !== null;
  const centavos = esFinal ? cita.precioFinalCentavos : cita.precioCentavos;
  return {
    etiqueta: esFinal ? "Precio final" : "Precio",
    valor: formatearPrecioCop(
      precioCentavosACop(centavos ?? cita.precioCentavos),
    ),
  };
}
