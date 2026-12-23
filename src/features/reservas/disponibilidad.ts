import { RESERVAS_MVP } from "@/config/reservas";
import {
  diaSemanaBogota,
  diferenciaDiasFechaLocal,
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  sumarDiasFechaLocal,
} from "@/lib/fechas";

/**
 * Motor puro de disponibilidad del MVP.
 *
 * Recibe datos ya leídos de la base (horarios, bloqueos y citas) y calcula
 * huecos reservables sin acceder a red ni a base de datos. Las fechas de
 * entrada se expresan en hora local de Colombia; los instantes de salida son
 * UTC. La selección «cualquiera» asigna siempre un profesional concreto de
 * forma determinista: menor carga del día y, en empate, menor `id`.
 */

export interface TramoAtencion {
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
}

export interface Intervalo {
  inicio: Date;
  fin: Date;
}

export interface ServicioReservable {
  id: string;
  duracionMin: number;
}

export interface ProfesionalDisponibilidad {
  id: string;
  nombre: string;
  activo: boolean;
  esAtendible: boolean;
  serviciosIds: readonly string[];
  tramos: readonly TramoAtencion[];
  bloqueos: readonly Intervalo[];
  /** Solo citas que bloquean el horario (no canceladas). */
  citas: readonly Intervalo[];
}

export interface OpcionesDisponibilidad {
  ahora: Date;
  pasoMinutos?: number;
  antelacionMinimaMinutos?: number;
  maximoDiasAdelanto?: number;
}

export interface HuecoDisponible {
  inicio: Date;
  fin: Date;
  memberId: string;
  memberNombre: string;
}

export interface DiaDisponible {
  fecha: string;
  huecos: HuecoDisponible[];
}

export interface ConsultaDisponibilidad {
  profesionales: readonly ProfesionalDisponibilidad[];
  servicio: ServicioReservable;
  desde: string;
  hasta: string;
  miembroId?: string;
  opciones: OpcionesDisponibilidad;
}

interface OpcionesResueltas {
  ahora: Date;
  pasoMinutos: number;
  antelacionMinimaMinutos: number;
  maximoDiasAdelanto: number;
}

function resolverOpciones(
  opciones: OpcionesDisponibilidad,
): OpcionesResueltas | null {
  const resueltas: OpcionesResueltas = {
    ahora: opciones.ahora,
    pasoMinutos: opciones.pasoMinutos ?? RESERVAS_MVP.pasoMinutos,
    antelacionMinimaMinutos:
      opciones.antelacionMinimaMinutos ?? RESERVAS_MVP.antelacionMinimaMinutos,
    maximoDiasAdelanto:
      opciones.maximoDiasAdelanto ?? RESERVAS_MVP.maximoDiasAdelanto,
  };
  if (
    Number.isNaN(resueltas.ahora.getTime()) ||
    !Number.isInteger(resueltas.pasoMinutos) ||
    resueltas.pasoMinutos <= 0 ||
    !Number.isInteger(resueltas.antelacionMinimaMinutos) ||
    resueltas.antelacionMinimaMinutos < 0 ||
    !Number.isInteger(resueltas.maximoDiasAdelanto) ||
    resueltas.maximoDiasAdelanto <= 0
  ) {
    return null;
  }
  return resueltas;
}

function esProfesionalElegible(
  profesional: ProfesionalDisponibilidad,
  servicioId: string,
): boolean {
  return (
    profesional.activo &&
    profesional.esAtendible &&
    profesional.serviciosIds.includes(servicioId)
  );
}

function solapaConAlguno(
  inicioMs: number,
  finMs: number,
  intervalos: readonly Intervalo[],
): boolean {
  return intervalos.some((intervalo) => {
    const inicioIntervalo = intervalo.inicio.getTime();
    const finIntervalo = intervalo.fin.getTime();
    if (
      Number.isNaN(inicioIntervalo) ||
      Number.isNaN(finIntervalo) ||
      finIntervalo <= inicioIntervalo
    ) {
      return false;
    }
    // Rangos semiabiertos [inicio, fin): una cita adyacente no se solapa.
    return inicioIntervalo < finMs && finIntervalo > inicioMs;
  });
}

function rangoPermitido(
  desde: string,
  hasta: string,
  opciones: OpcionesResueltas,
): { desde: string; hasta: string } | null {
  const hoy = fechaLocalBogota(opciones.ahora);
  if (!hoy) {
    return null;
  }
  const diferenciaDesde = diferenciaDiasFechaLocal(hoy, desde);
  const diferenciaHasta = diferenciaDiasFechaLocal(hoy, hasta);
  if (
    diferenciaDesde === null ||
    diferenciaHasta === null ||
    diferenciaHasta < 0 ||
    diferenciaDesde > opciones.maximoDiasAdelanto
  ) {
    return null;
  }

  const inicio = diferenciaDesde < 0 ? hoy : desde;
  const finLimite =
    sumarDiasFechaLocal(hoy, opciones.maximoDiasAdelanto) ?? hoy;
  const fin = diferenciaHasta > opciones.maximoDiasAdelanto ? finLimite : hasta;
  if (diferenciaDiasFechaLocal(inicio, fin)! < 0) {
    return null;
  }
  return { desde: inicio, hasta: fin };
}

/**
 * Huecos de un profesional para una fecha local concreta. Devuelve `[]` si
 * el profesional no es elegible, la fecha está fuera del rango permitido o
 * no hay tramos configurados para ese día.
 */
export function calcularHuecosDia(
  profesional: ProfesionalDisponibilidad,
  servicio: ServicioReservable,
  fecha: string,
  opciones: OpcionesDisponibilidad,
): HuecoDisponible[] {
  const resueltas = resolverOpciones(opciones);
  if (
    !resueltas ||
    !esProfesionalElegible(profesional, servicio.id) ||
    !Number.isInteger(servicio.duracionMin) ||
    servicio.duracionMin <= 0
  ) {
    return [];
  }

  const hoy = fechaLocalBogota(resueltas.ahora);
  const diferencia = diferenciaDiasFechaLocal(hoy, fecha);
  if (
    !hoy ||
    diferencia === null ||
    diferencia < 0 ||
    diferencia > resueltas.maximoDiasAdelanto
  ) {
    return [];
  }

  const inicioDia = fechaLocalHoraBogotaAUtc(fecha, "00:00");
  if (!inicioDia) {
    return [];
  }
  const diaSemana = diaSemanaBogota(inicioDia);
  const limiteMs =
    resueltas.ahora.getTime() + resueltas.antelacionMinimaMinutos * 60_000;
  const duracionMs = servicio.duracionMin * 60_000;
  const pasoMs = resueltas.pasoMinutos * 60_000;
  const ocupados: readonly Intervalo[] = [
    ...profesional.bloqueos,
    ...profesional.citas,
  ];
  const tramos = profesional.tramos
    .filter((tramo) => tramo.diaSemana === diaSemana)
    .sort(
      (a, b) =>
        a.horaInicio.localeCompare(b.horaInicio) ||
        a.horaFin.localeCompare(b.horaFin),
    );

  const huecos: HuecoDisponible[] = [];
  const iniciosVistos = new Set<number>();

  for (const tramo of tramos) {
    const inicioTramo = fechaLocalHoraBogotaAUtc(fecha, tramo.horaInicio);
    const finTramo = fechaLocalHoraBogotaAUtc(fecha, tramo.horaFin);
    if (!inicioTramo || !finTramo) {
      continue;
    }
    const inicioTramoMs = inicioTramo.getTime();
    const finTramoMs = finTramo.getTime();
    if (finTramoMs - inicioTramoMs < duracionMs) {
      continue;
    }

    let cursorMs = inicioTramoMs;
    if (cursorMs < limiteMs) {
      const pasos = Math.ceil((limiteMs - cursorMs) / pasoMs);
      cursorMs = inicioTramoMs + pasos * pasoMs;
    }

    while (cursorMs + duracionMs <= finTramoMs) {
      const finMs = cursorMs + duracionMs;
      if (
        !iniciosVistos.has(cursorMs) &&
        !solapaConAlguno(cursorMs, finMs, ocupados)
      ) {
        iniciosVistos.add(cursorMs);
        huecos.push({
          inicio: new Date(cursorMs),
          fin: new Date(finMs),
          memberId: profesional.id,
          memberNombre: profesional.nombre,
        });
      }
      cursorMs += pasoMs;
    }
  }

  return huecos.sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
}

/**
 * Huecos de un profesional en un rango de fechas locales. Solo devuelve días
 * con al menos un hueco; el rango se recorta al máximo de días permitido.
 */
export function calcularHuecosProfesionalEnRango(
  profesional: ProfesionalDisponibilidad,
  servicio: ServicioReservable,
  desde: string,
  hasta: string,
  opciones: OpcionesDisponibilidad,
): DiaDisponible[] {
  const resueltas = resolverOpciones(opciones);
  if (!resueltas) {
    return [];
  }
  const rango = rangoPermitido(desde, hasta, resueltas);
  if (!rango) {
    return [];
  }

  const dias: DiaDisponible[] = [];
  let fecha: string | null = rango.desde;
  while (fecha && fecha <= rango.hasta) {
    const huecos = calcularHuecosDia(profesional, servicio, fecha, opciones);
    if (huecos.length > 0) {
      dias.push({ fecha, huecos });
    }
    fecha = sumarDiasFechaLocal(fecha, 1);
  }
  return dias;
}

/**
 * Carga del día de un profesional en minutos: suma del tiempo ocupado por sus
 * citas dentro del día local. Es la base del orden determinista de «cualquiera».
 */
export function cargaMinutosDia(
  profesional: ProfesionalDisponibilidad,
  fecha: string,
): number {
  const inicioDia = fechaLocalHoraBogotaAUtc(fecha, "00:00");
  const siguiente = sumarDiasFechaLocal(fecha, 1);
  const finDia = siguiente
    ? fechaLocalHoraBogotaAUtc(siguiente, "00:00")
    : null;
  if (!inicioDia || !finDia) {
    return 0;
  }
  const inicioDiaMs = inicioDia.getTime();
  const finDiaMs = finDia.getTime();

  let total = 0;
  for (const cita of profesional.citas) {
    const inicio = Math.max(cita.inicio.getTime(), inicioDiaMs);
    const fin = Math.min(cita.fin.getTime(), finDiaMs);
    if (Number.isFinite(inicio) && Number.isFinite(fin) && fin > inicio) {
      total += fin - inicio;
    }
  }
  return total / 60_000;
}

/**
 * Disponibilidad con «cualquiera»: para cada hora elige el profesional
 * elegible con menor carga del día y, en empate, el `id` lexicográficamente
 * menor. Nunca devuelve dos huecos a la misma hora.
 */
export function calcularDisponibilidadCualquiera(
  profesionales: readonly ProfesionalDisponibilidad[],
  servicio: ServicioReservable,
  desde: string,
  hasta: string,
  opciones: OpcionesDisponibilidad,
): DiaDisponible[] {
  const resueltas = resolverOpciones(opciones);
  if (!resueltas) {
    return [];
  }
  const rango = rangoPermitido(desde, hasta, resueltas);
  if (!rango) {
    return [];
  }

  const elegibles = profesionales.filter((profesional) =>
    esProfesionalElegible(profesional, servicio.id),
  );
  if (elegibles.length === 0) {
    return [];
  }

  const dias: DiaDisponible[] = [];
  let fecha: string | null = rango.desde;
  while (fecha && fecha <= rango.hasta) {
    const cargas = new Map<string, number>();
    for (const profesional of elegibles) {
      cargas.set(profesional.id, cargaMinutosDia(profesional, fecha));
    }

    const porInicio = new Map<number, HuecoDisponible>();
    for (const profesional of elegibles) {
      for (const hueco of calcularHuecosDia(
        profesional,
        servicio,
        fecha,
        opciones,
      )) {
        const actual = porInicio.get(hueco.inicio.getTime());
        if (!actual) {
          porInicio.set(hueco.inicio.getTime(), hueco);
          continue;
        }
        const cargaActual = cargas.get(actual.memberId) ?? 0;
        const cargaCandidato = cargas.get(hueco.memberId) ?? 0;
        if (
          cargaCandidato < cargaActual ||
          (cargaCandidato === cargaActual &&
            hueco.memberId.localeCompare(actual.memberId) < 0)
        ) {
          porInicio.set(hueco.inicio.getTime(), hueco);
        }
      }
    }

    const huecos = [...porInicio.values()].sort(
      (a, b) => a.inicio.getTime() - b.inicio.getTime(),
    );
    if (huecos.length > 0) {
      dias.push({ fecha, huecos });
    }
    fecha = sumarDiasFechaLocal(fecha, 1);
  }
  return dias;
}

/**
 * Punto de entrada del motor: con `miembroId` calcula ese profesional; sin él
 * aplica la selección determinista de «cualquiera».
 */
export function calcularDisponibilidad(
  consulta: ConsultaDisponibilidad,
): DiaDisponible[] {
  if (consulta.miembroId) {
    const profesional = consulta.profesionales.find(
      (item) => item.id === consulta.miembroId,
    );
    if (!profesional) {
      return [];
    }
    return calcularHuecosProfesionalEnRango(
      profesional,
      consulta.servicio,
      consulta.desde,
      consulta.hasta,
      consulta.opciones,
    );
  }
  return calcularDisponibilidadCualquiera(
    consulta.profesionales,
    consulta.servicio,
    consulta.desde,
    consulta.hasta,
    consulta.opciones,
  );
}
