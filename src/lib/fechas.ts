/**
 * Conversiones de fecha y hora del MVP (Colombia, America/Bogota).
 *
 * Colombia usa UTC-5 todo el año, sin horario de verano. Las horas semanales
 * (`working_hours`) se guardan como `time` local sin zona; los bloqueos y citas
 * (`time_off`, `appointments`) se guardan como instantes UTC. Estas funciones
 * convierten de forma explícita sin depender de la zona horaria del navegador
 * ni del servidor, y sin librerías externas.
 */

export const OFFSET_BOGOTA_MINUTOS = -300;

const PATRON_HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;
const PATRON_FECHA_HORA_LOCAL =
  /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;

function esBisiesto(anio: number): boolean {
  return (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;
}

function diasDelMes(anio: number, mes: number): number {
  switch (mes) {
    case 2:
      return esBisiesto(anio) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/** `true` si `valor` es una hora local válida en formato `HH:MM` (00:00-23:59). */
export function esHoraLocalValida(valor: string): boolean {
  return PATRON_HORA.test(valor);
}

/**
 * Normaliza la hora que devuelve Postgres (`time`, normalmente `HH:MM:SS`) a
 * `HH:MM` para la interfaz y los tipos del dominio.
 */
export function horaLocalDesdeBd(valor: string): string {
  return valor.slice(0, 5);
}

/**
 * `true` si `valor` es una fecha y hora local válida en formato
 * `YYYY-MM-DDTHH:mm` (el valor de un `input type="datetime-local"`).
 */
export function esFechaHoraLocalValida(valor: string): boolean {
  const coincidencia = PATRON_FECHA_HORA_LOCAL.exec(valor);
  if (!coincidencia) {
    return false;
  }
  const anio = Number(coincidencia[1]);
  const mes = Number(coincidencia[2]);
  const dia = Number(coincidencia[3]);
  if (anio < 1 || mes < 1 || mes > 12) {
    return false;
  }
  return dia >= 1 && dia <= diasDelMes(anio, mes);
}

/**
 * Interpreta una fecha y hora local de Colombia (`YYYY-MM-DDTHH:mm`) como el
 * instante UTC correspondiente. Devuelve `null` si el texto no es válido.
 */
export function fechaHoraLocalBogotaAUtc(valorLocal: string): Date | null {
  const coincidencia = PATRON_FECHA_HORA_LOCAL.exec(valorLocal);
  if (!coincidencia || !esFechaHoraLocalValida(valorLocal)) {
    return null;
  }
  const anio = Number(coincidencia[1]);
  const mes = Number(coincidencia[2]);
  const dia = Number(coincidencia[3]);
  const hora = Number(coincidencia[4]);
  const minuto = Number(coincidencia[5]);

  // La hora local de Bogotá es UTC-5: el instante UTC es local + 5 horas.
  const fecha = new Date(0);
  fecha.setUTCFullYear(anio, mes - 1, dia);
  fecha.setUTCHours(hora - OFFSET_BOGOTA_MINUTOS / 60, minuto, 0, 0);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/**
 * Convierte un instante UTC al valor `YYYY-MM-DDTHH:mm` en hora de Colombia,
 * listo para un `input type="datetime-local"`.
 */
export function fechaUtcAInputLocalBogota(fecha: Date): string {
  if (Number.isNaN(fecha.getTime())) {
    return "";
  }
  const local = new Date(fecha.getTime() + OFFSET_BOGOTA_MINUTOS * 60_000);
  return local.toISOString().slice(0, 16);
}

function partesFechaHoraBogota(
  fecha: Date,
): { fecha: string; hora: string } | null {
  if (Number.isNaN(fecha.getTime())) {
    return null;
  }
  const local = new Date(fecha.getTime() + OFFSET_BOGOTA_MINUTOS * 60_000);
  const anio = String(local.getUTCFullYear()).padStart(4, "0");
  const mes = String(local.getUTCMonth() + 1).padStart(2, "0");
  const dia = String(local.getUTCDate()).padStart(2, "0");
  const hora = String(local.getUTCHours()).padStart(2, "0");
  const minuto = String(local.getUTCMinutes()).padStart(2, "0");
  return { fecha: `${dia}/${mes}/${anio}`, hora: `${hora}:${minuto}` };
}

/** Formatea un instante UTC como `dd/mm/aaaa, HH:mm` en hora de Colombia. */
export function formatearFechaHoraBogota(fecha: Date): string {
  const partes = partesFechaHoraBogota(fecha);
  if (!partes) {
    return "";
  }
  return `${partes.fecha}, ${partes.hora}`;
}

/**
 * Formatea un rango de instantes en hora de Colombia. Si ambos caen el mismo
 * día muestra la fecha una vez (`dd/mm/aaaa, HH:mm a HH:mm`).
 */
export function formatearRangoHorarioBogota(inicio: Date, fin: Date): string {
  const inicioPartes = partesFechaHoraBogota(inicio);
  const finPartes = partesFechaHoraBogota(fin);
  if (!inicioPartes || !finPartes) {
    return "";
  }
  if (inicioPartes.fecha === finPartes.fecha) {
    return `${inicioPartes.fecha}, ${inicioPartes.hora} a ${finPartes.hora}`;
  }
  return `${inicioPartes.fecha}, ${inicioPartes.hora} a ${finPartes.fecha}, ${finPartes.hora}`;
}
