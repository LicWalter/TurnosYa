import {
  esFechaLocalValida,
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  fechaUtcAInputLocalBogota,
  formatearFechaLocalLegible,
  sumarDiasFechaLocal,
} from "@/lib/fechas";
import type { CitaAgenda, VistaAgenda } from "./types";

export interface RangoAgenda {
  fecha: string;
  vista: VistaAgenda;
  /** Primer dia local mostrado (el mismo dia o el lunes de la semana). */
  desdeLocal: string;
  /** Dia local siguiente al ultimo mostrado (limite exclusivo). */
  hastaLocal: string;
  /** Instante UTC inclusivo del inicio del rango. */
  inicio: string;
  /** Instante UTC exclusivo del fin del rango. */
  fin: string;
  dias: string[];
}

function partesFechaLocal(
  fechaLocal: string,
): { anio: number; mes: number; dia: number } | null {
  if (!esFechaLocalValida(fechaLocal)) {
    return null;
  }
  return {
    anio: Number(fechaLocal.slice(0, 4)),
    mes: Number(fechaLocal.slice(5, 7)),
    dia: Number(fechaLocal.slice(8, 10)),
  };
}

/** Lunes de la semana local que contiene `fechaLocal`. */
export function inicioSemanaLocal(fechaLocal: string): string | null {
  const partes = partesFechaLocal(fechaLocal);
  if (!partes) {
    return null;
  }
  const mediodia = new Date(
    Date.UTC(partes.anio, partes.mes - 1, partes.dia, 12, 0, 0),
  );
  const diaSemana = mediodia.getUTCDay();
  const desplazamiento = (diaSemana + 6) % 7;
  return sumarDiasFechaLocal(fechaLocal, -desplazamiento);
}

/**
 * Calcula el rango local de Bogota y su equivalente UTC para la vista diaria
 * o semanal (semana de lunes a domingo). El rango es semiabierto [inicio, fin).
 */
export function calcularRangoAgenda(
  fechaLocal: string,
  vista: VistaAgenda,
): RangoAgenda | null {
  if (
    !esFechaLocalValida(fechaLocal) ||
    (vista !== "dia" && vista !== "semana")
  ) {
    return null;
  }
  const desdeLocal =
    vista === "dia" ? fechaLocal : inicioSemanaLocal(fechaLocal);
  if (!desdeLocal) {
    return null;
  }
  const cantidadDias = vista === "dia" ? 1 : 7;
  const hastaLocal = sumarDiasFechaLocal(desdeLocal, cantidadDias);
  if (!hastaLocal) {
    return null;
  }
  const inicio = fechaLocalHoraBogotaAUtc(desdeLocal, "00:00");
  const fin = fechaLocalHoraBogotaAUtc(hastaLocal, "00:00");
  if (!inicio || !fin) {
    return null;
  }
  const dias: string[] = [];
  for (let indice = 0; indice < cantidadDias; indice += 1) {
    const dia = sumarDiasFechaLocal(desdeLocal, indice);
    if (!dia) {
      return null;
    }
    dias.push(dia);
  }
  return {
    fecha: fechaLocal,
    vista,
    desdeLocal,
    hastaLocal,
    inicio: inicio.toISOString(),
    fin: fin.toISOString(),
    dias,
  };
}

export function capitalizar(texto: string): string {
  if (!texto) {
    return texto;
  }
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Ejemplo: "Lunes, 21 de diciembre de 2026". */
export function formatearFechaLargaLocal(fechaLocal: string): string {
  const partes = partesFechaLocal(fechaLocal);
  if (!partes) {
    return "";
  }
  const fecha = new Date(
    Date.UTC(partes.anio, partes.mes - 1, partes.dia, 12, 0, 0),
  );
  const texto = new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(fecha);
  return capitalizar(texto);
}

/** Ejemplo: "Lunes, 21 de diciembre". */
export function formatearDiaLocal(fechaLocal: string): string {
  return capitalizar(formatearFechaLocalLegible(fechaLocal));
}

function nombreMes(fechaLocal: string): string {
  const partes = partesFechaLocal(fechaLocal);
  if (!partes) {
    return "";
  }
  return new Intl.DateTimeFormat("es-CO", {
    month: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(partes.anio, partes.mes - 1, partes.dia, 12)));
}

/**
 * Etiqueta legible de una semana local de lunes a domingo.
 * Ejemplos: "21 al 27 de diciembre de 2026",
 * "28 de diciembre de 2026 al 3 de enero de 2027".
 */
export function formatearRangoSemana(desdeLocal: string): string {
  const partesDesde = partesFechaLocal(desdeLocal);
  const hastaLocal = sumarDiasFechaLocal(desdeLocal, 6);
  const partesHasta = hastaLocal ? partesFechaLocal(hastaLocal) : null;
  if (!partesDesde || !partesHasta) {
    return "";
  }
  const mesDesde = nombreMes(desdeLocal);
  const mesHasta = hastaLocal ? nombreMes(hastaLocal) : "";
  if (
    partesDesde.anio === partesHasta.anio &&
    partesDesde.mes === partesHasta.mes
  ) {
    return `${partesDesde.dia} al ${partesHasta.dia} de ${mesDesde} de ${partesDesde.anio}`;
  }
  if (partesDesde.anio === partesHasta.anio) {
    return `${partesDesde.dia} de ${mesDesde} al ${partesHasta.dia} de ${mesHasta} de ${partesDesde.anio}`;
  }
  return `${partesDesde.dia} de ${mesDesde} de ${partesDesde.anio} al ${partesHasta.dia} de ${mesHasta} de ${partesHasta.anio}`;
}

export interface GrupoCitasDia {
  fecha: string;
  citas: CitaAgenda[];
}

/** Agrupa las citas por su dia local de Bogota, en el orden de `dias`. */
export function agruparCitasPorDia(
  citas: readonly CitaAgenda[],
  dias: readonly string[],
): GrupoCitasDia[] {
  const porDia = new Map<string, CitaAgenda[]>();
  for (const dia of dias) {
    porDia.set(dia, []);
  }
  for (const cita of citas) {
    const fecha = fechaLocalBogota(new Date(cita.inicio));
    const grupo = porDia.get(fecha);
    if (grupo) {
      grupo.push(cita);
    }
  }
  return dias.map((fecha) => {
    const delDia = porDia.get(fecha) ?? [];
    delDia.sort(
      (a, b) =>
        new Date(a.inicio).getTime() - new Date(b.inicio).getTime() ||
        a.id.localeCompare(b.id),
    );
    return { fecha, citas: delDia };
  });
}

/** Hora local de Bogota `HH:mm` de un instante UTC en formato ISO. */
export function horaLocalDeInstante(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) {
    return "";
  }
  return fechaUtcAInputLocalBogota(fecha).slice(11, 16);
}

/** Rango horario local `HH:mm a HH:mm` de una cita. */
export function rangoHorarioCita(
  cita: Pick<CitaAgenda, "inicio" | "fin">,
): string {
  const inicio = horaLocalDeInstante(cita.inicio);
  const fin = horaLocalDeInstante(cita.fin);
  if (!inicio || !fin) {
    return "";
  }
  return `${inicio} a ${fin}`;
}
