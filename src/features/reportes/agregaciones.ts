import {
  diaSemanaBogota,
  diferenciaDiasFechaLocal,
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  rangoMesBogota,
  sumarDiasFechaLocal,
} from "@/lib/fechas";

export const PERIODOS = {
  semana: "Esta semana",
  mes: "Este mes",
  "mes-anterior": "Mes anterior",
  "90-dias": "Últimos 90 días",
} as const;
export type Periodo = keyof typeof PERIODOS;

export function leerPeriodo(valor: unknown): Periodo {
  return typeof valor === "string" && Object.hasOwn(PERIODOS, valor)
    ? (valor as Periodo)
    : "mes";
}

/** Rango `[inicio, fin)` en UTC y su primer y último día en Colombia. */
export interface RangoReporte {
  inicio: Date;
  fin: Date;
  desde: string;
  hasta: string;
}

function sumarDias(fecha: string, dias: number): string {
  const resultado = sumarDiasFechaLocal(fecha, dias);
  if (!resultado) {
    throw new Error("Fecha local inválida.");
  }
  return resultado;
}

function crearRango(desde: string, hasta: string): RangoReporte {
  const inicio = fechaLocalHoraBogotaAUtc(desde, "00:00");
  const fin = fechaLocalHoraBogotaAUtc(sumarDias(hasta, 1), "00:00");
  if (!inicio || !fin) {
    throw new Error("Rango de reporte inválido.");
  }
  return { inicio, fin, desde, hasta };
}

/** La semana va de lunes a domingo; los meses son los de Colombia. */
export function rangoDePeriodo(periodo: Periodo, ahora: Date): RangoReporte {
  const hoy = fechaLocalBogota(ahora);
  if (periodo === "semana") {
    const lunes = sumarDias(hoy, -((diaSemanaBogota(ahora) + 6) % 7));
    return crearRango(lunes, sumarDias(lunes, 6));
  }
  if (periodo === "90-dias") {
    return crearRango(sumarDias(hoy, -89), hoy);
  }
  const actual = rangoMesBogota(ahora);
  const { inicio, fin } =
    periodo === "mes"
      ? actual
      : rangoMesBogota(new Date(actual.inicio.getTime() - 1));
  return crearRango(
    fechaLocalBogota(inicio),
    fechaLocalBogota(new Date(fin.getTime() - 1)),
  );
}

export interface CitaReporte {
  inicio: Date;
  estado: string;
  precioFinalCentavos: number | null;
  servicioId: string;
  servicioNombre: string;
  clienteId: string;
  clienteNombre: string;
}

export interface TramoIngresos {
  desde: string;
  hasta: string;
  centavos: number;
}

export interface Reporte {
  ingresosCentavos: number;
  atendidas: number;
  inasistencias: number;
  /** Fracción 0-1 sobre atendidas e inasistencias; `null` si no hay ninguna. */
  tasaInasistencia: number | null;
  serie: TramoIngresos[];
  servicios: { id: string; nombre: string; citas: number; centavos: number }[];
  clientes: { id: string; nombre: string; citas: number; centavos: number }[];
}

export const MAX_CLIENTES_FRECUENTES = 5;
const DIAS_MAXIMOS_POR_DIA = 31;

function crearSerie(rango: RangoReporte): TramoIngresos[] {
  const dias = (diferenciaDiasFechaLocal(rango.desde, rango.hasta) ?? 0) + 1;
  const paso = dias > DIAS_MAXIMOS_POR_DIA ? 7 : 1;
  const serie: TramoIngresos[] = [];
  for (let dia = 0; dia < dias; dia += paso) {
    serie.push({
      desde: sumarDias(rango.desde, dia),
      hasta: sumarDias(rango.desde, Math.min(dia + paso, dias) - 1),
      centavos: 0,
    });
  }
  return serie;
}

/**
 * Totales del periodo por fecha de la cita. Solo suman ingresos las citas
 * `atendida` con precio final; las canceladas y las confirmadas no cuentan
 * en ninguna cifra.
 */
export function agregarReporte(
  citas: readonly CitaReporte[],
  rango: RangoReporte,
): Reporte {
  const serie = crearSerie(rango);
  const paso = serie.length > 1 && serie[0].desde !== serie[0].hasta ? 7 : 1;
  const servicios = new Map<string, Reporte["servicios"][number]>();
  const clientes = new Map<string, Reporte["clientes"][number]>();
  let ingresosCentavos = 0;
  let atendidas = 0;
  let inasistencias = 0;

  for (const cita of citas) {
    if (cita.inicio < rango.inicio || cita.inicio >= rango.fin) {
      continue;
    }
    if (cita.estado === "no_asistio") {
      inasistencias += 1;
      continue;
    }
    if (cita.estado !== "atendida") {
      continue;
    }
    const centavos = cita.precioFinalCentavos ?? 0;
    atendidas += 1;
    ingresosCentavos += centavos;
    const dia = diferenciaDiasFechaLocal(
      rango.desde,
      fechaLocalBogota(cita.inicio),
    );
    serie[Math.floor((dia ?? 0) / paso)].centavos += centavos;

    const servicio = servicios.get(cita.servicioId) ?? {
      id: cita.servicioId,
      nombre: cita.servicioNombre,
      citas: 0,
      centavos: 0,
    };
    servicio.citas += 1;
    servicio.centavos += centavos;
    servicios.set(cita.servicioId, servicio);

    const cliente = clientes.get(cita.clienteId) ?? {
      id: cita.clienteId,
      nombre: cita.clienteNombre,
      citas: 0,
      centavos: 0,
    };
    cliente.citas += 1;
    cliente.centavos += centavos;
    clientes.set(cita.clienteId, cliente);
  }

  const cerradas = atendidas + inasistencias;
  return {
    ingresosCentavos,
    atendidas,
    inasistencias,
    tasaInasistencia: cerradas === 0 ? null : inasistencias / cerradas,
    serie,
    servicios: [...servicios.values()].sort(
      (a, b) =>
        b.centavos - a.centavos ||
        b.citas - a.citas ||
        a.nombre.localeCompare(b.nombre, "es"),
    ),
    clientes: [...clientes.values()]
      .sort(
        (a, b) =>
          b.citas - a.citas ||
          b.centavos - a.centavos ||
          a.nombre.localeCompare(b.nombre, "es"),
      )
      .slice(0, MAX_CLIENTES_FRECUENTES),
  };
}

/** Tope del eje: el primer valor «redondo» que cubre el máximo. */
export function topeEje(maximo: number): number {
  if (maximo <= 0) {
    return 0;
  }
  const potencia = 10 ** Math.floor(Math.log10(maximo));
  const factor = [1, 2, 4, 5, 10].find((n) => n * potencia >= maximo) ?? 10;
  return factor * potencia;
}
