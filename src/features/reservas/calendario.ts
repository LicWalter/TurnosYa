import { createHash } from "node:crypto";
import { ETIQUETA_ESTADO_CITA, type CitaPublicaPorToken } from "./types";

const LIMITE_OCTETOS_LINEA = 75;

/** Escapa un valor de texto según RFC 5545 (TEXT). */
export function escaparTextoIcs(valor: string): string {
  return valor
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

/**
 * Pliega una línea de contenido a 75 octetos como máximo, usando CRLF + un
 * espacio inicial en las continuaciones. Cuenta bytes UTF-8 para no partir
 * caracteres acentuados o emojis.
 */
export function plegarLineaIcs(linea: string): string {
  const partes: string[] = [];
  let actual = "";
  let bytes = 0;

  for (const caracter of linea) {
    const peso = Buffer.byteLength(caracter, "utf8");
    if (bytes + peso > LIMITE_OCTETOS_LINEA && actual.length > 0) {
      partes.push(actual);
      actual = ` ${caracter}`;
      bytes = 1 + peso;
    } else {
      actual += caracter;
      bytes += peso;
    }
  }
  partes.push(actual);
  return partes.join("\r\n");
}

function dosDigitos(valor: number): string {
  return String(valor).padStart(2, "0");
}

/** Formatea un instante UTC como `YYYYMMDDTHHmmssZ` (RFC 5545). */
export function formatearFechaIcsUtc(fecha: Date): string {
  if (Number.isNaN(fecha.getTime())) {
    throw new Error("Fecha inválida para el calendario.");
  }
  return (
    `${fecha.getUTCFullYear()}${dosDigitos(fecha.getUTCMonth() + 1)}` +
    `${dosDigitos(fecha.getUTCDate())}T${dosDigitos(fecha.getUTCHours())}` +
    `${dosDigitos(fecha.getUTCMinutes())}${dosDigitos(fecha.getUTCSeconds())}Z`
  );
}

function describirDuracion(minutos: number): string {
  if (minutos < 60) {
    return `${minutos} min`;
  }
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return resto === 0 ? `${horas} h` : `${horas} h ${resto} min`;
}

/** Nombre de archivo seguro para la descarga `.ics`. */
export function nombreArchivoIcs(slug: string): string {
  const seguro = slug
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 40);
  return `cita-${seguro || "turnoya"}.ics`;
}

export interface OpcionesIcsCita {
  /** Token opaco de la cita; solo se usa su hash en el UID, nunca en claro. */
  token: string;
  /** Reloj inyectable para pruebas. */
  ahora?: Date;
}

/**
 * Genera un archivo iCalendar (RFC 5545) para una cita. Solo incluye datos
 * públicos del negocio, servicio, profesional y horario; no contiene PII del
 * cliente ni el token en claro. Las fechas se expresan en UTC.
 */
export function generarIcsCita(
  cita: CitaPublicaPorToken,
  opciones: OpcionesIcsCita,
): string {
  const inicio = new Date(cita.inicio);
  const fin = new Date(cita.fin);
  if (Number.isNaN(inicio.getTime()) || Number.isNaN(fin.getTime())) {
    throw new Error("La cita no tiene fechas válidas para el calendario.");
  }
  if (fin.getTime() <= inicio.getTime()) {
    throw new Error("El rango de la cita no es válido para el calendario.");
  }

  const ahora = opciones.ahora ?? new Date();
  const uid = `${createHash("sha256").update(opciones.token).digest("hex").slice(0, 32)}@turnoya`;
  const estadoIcs = cita.estado === "cancelada" ? "CANCELLED" : "CONFIRMED";
  const descripcion = [
    `Servicio: ${cita.servicio.nombre}`,
    `Profesional: ${cita.profesional}`,
    `Duración: ${describirDuracion(cita.servicio.duracionMin)}`,
    `Estado: ${ETIQUETA_ESTADO_CITA[cita.estado]}`,
  ].join("\n");

  const lineas = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TurnoYa//Reservas//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${formatearFechaIcsUtc(ahora)}`,
    `DTSTART:${formatearFechaIcsUtc(inicio)}`,
    `DTEND:${formatearFechaIcsUtc(fin)}`,
    `SUMMARY:${escaparTextoIcs(
      `Cita de ${cita.servicio.nombre} en ${cita.negocio.nombre}`,
    )}`,
    `DESCRIPTION:${escaparTextoIcs(descripcion)}`,
    `STATUS:${estadoIcs}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return `${lineas.map(plegarLineaIcs).join("\r\n")}\r\n`;
}
