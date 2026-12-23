import { z } from "zod";
import {
  esFechaHoraLocalValida,
  esHoraLocalValida,
  fechaHoraLocalBogotaAUtc,
} from "@/lib/fechas";

const MENSAJE_DIA = "Elige un día de la semana válido (de lunes a domingo).";
const MENSAJE_HORA = "Ingresa una hora válida en formato HH:MM.";
const MENSAJE_RANGO_TRAMO =
  "La hora de fin debe ser posterior a la hora de inicio.";
const MENSAJE_SOLAPAMIENTO = "Los tramos de un mismo día no pueden solaparse.";
const MENSAJE_FECHA_LOCAL =
  "Ingresa una fecha y hora válidas en hora de Colombia.";
const MENSAJE_RANGO_BLOQUEO =
  "El fin del bloqueo debe ser posterior al inicio.";
const MENSAJE_MOTIVO_LARGO = "El motivo no puede superar 120 caracteres.";

export const MAX_TRAMOS_POR_DIA = 48;
export const MAX_TRAMOS_SEMANA = 7 * MAX_TRAMOS_POR_DIA;
export const BLOQUEO_MOTIVO_MAX = 120;

export const esquemaMiembroId = z.uuid({
  error: "El miembro no es válido.",
});

const diaSemana = z
  .number({ error: MENSAJE_DIA })
  .int({ error: MENSAJE_DIA })
  .min(0, { error: MENSAJE_DIA })
  .max(6, { error: MENSAJE_DIA });

const horaLocal = z
  .string({ error: MENSAJE_HORA })
  .trim()
  .refine(esHoraLocalValida, { error: MENSAJE_HORA });

export interface TramoSemanal {
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
}

/** `true` si dos tramos del mismo día se cruzan (los adyacentes no se cruzan). */
export function seSolapanTramos(
  tramoA: TramoSemanal,
  tramoB: TramoSemanal,
): boolean {
  return (
    tramoA.diaSemana === tramoB.diaSemana &&
    tramoA.horaInicio < tramoB.horaFin &&
    tramoB.horaInicio < tramoA.horaFin
  );
}

/** `true` si algún par de tramos del mismo día se solapa. */
export function hayTramosSolapados(tramos: readonly TramoSemanal[]): boolean {
  const ordenados = [...tramos].sort(
    (a, b) =>
      a.diaSemana - b.diaSemana ||
      a.horaInicio.localeCompare(b.horaInicio) ||
      a.horaFin.localeCompare(b.horaFin),
  );
  for (let indice = 0; indice < ordenados.length; indice += 1) {
    const actual = ordenados[indice];
    for (
      let siguiente = indice + 1;
      siguiente < ordenados.length;
      siguiente += 1
    ) {
      const candidato = ordenados[siguiente];
      if (candidato.diaSemana !== actual.diaSemana) {
        break;
      }
      if (seSolapanTramos(actual, candidato)) {
        return true;
      }
    }
  }
  return false;
}

const tramoBase = z
  .object({
    diaSemana,
    horaInicio: horaLocal,
    horaFin: horaLocal,
  })
  .refine((datos) => datos.horaInicio < datos.horaFin, {
    error: MENSAJE_RANGO_TRAMO,
    path: ["horaFin"],
  });

/** Lista semanal completa de tramos: sin solapamientos por día ni días fuera de 0-6. */
export const esquemaSemanaTramos = z
  .array(tramoBase, { error: "Los tramos de horario no son válidos." })
  .max(MAX_TRAMOS_SEMANA, {
    error: "No puedes registrar más de 336 tramos de horario por semana.",
  })
  .superRefine((tramos, contexto) => {
    const vistos = new Map<string, TramoSemanal>();
    for (const [indice, tramo] of tramos.entries()) {
      for (const previo of vistos.values()) {
        if (seSolapanTramos(previo, tramo)) {
          contexto.addIssue({
            code: "custom",
            path: [indice, "horaInicio"],
            message: MENSAJE_SOLAPAMIENTO,
          });
          return;
        }
      }
      vistos.set(`${tramo.diaSemana}-${tramo.horaInicio}`, tramo);
    }
  });

/** Tramos por día: sin solapamientos dentro de un mismo día. */
export const esquemaTramosDia = z
  .array(tramoBase)
  .max(MAX_TRAMOS_POR_DIA, {
    error: "No puedes registrar más de 48 tramos en un día.",
  })
  .superRefine((tramos, contexto) => {
    const ordenados = [...tramos].sort((a, b) =>
      a.horaInicio.localeCompare(b.horaInicio),
    );
    for (let indice = 1; indice < ordenados.length; indice += 1) {
      const anterior = ordenados[indice - 1];
      const actual = ordenados[indice];
      if (actual.horaInicio < anterior.horaFin) {
        contexto.addIssue({
          code: "custom",
          path: [indice, "horaInicio"],
          message: MENSAJE_SOLAPAMIENTO,
        });
        return;
      }
    }
  });

const rangoTramoValido = (datos: {
  horaInicio: string;
  horaFin: string;
}): boolean => datos.horaInicio < datos.horaFin;

/** Formulario de un tramo de horario: solo las horas del día. */
export const esquemaTramoFormulario = z
  .object({
    horaInicio: horaLocal,
    horaFin: horaLocal,
  })
  .refine(rangoTramoValido, {
    error: MENSAJE_RANGO_TRAMO,
    path: ["horaFin"],
  });

export const esquemaNuevoTramo = z
  .object({
    miembroId: esquemaMiembroId,
    diaSemana,
    horaInicio: horaLocal,
    horaFin: horaLocal,
  })
  .refine((datos) => datos.horaInicio < datos.horaFin, {
    error: MENSAJE_RANGO_TRAMO,
    path: ["horaFin"],
  });

export const esquemaEliminarTramo = z.object({
  id: z.uuid({ error: "El tramo de horario no es válido." }),
});

const fechaHoraLocal = z
  .string({ error: MENSAJE_FECHA_LOCAL })
  .trim()
  .refine(esFechaHoraLocalValida, { error: MENSAJE_FECHA_LOCAL });

const motivoBloqueo = z
  .string({ error: "El motivo no es válido." })
  .trim()
  .max(BLOQUEO_MOTIVO_MAX, { error: MENSAJE_MOTIVO_LARGO })
  .optional();

function rangoBloqueoValido(datos: {
  inicioLocal: string;
  finLocal: string;
}): boolean {
  const inicio = fechaHoraLocalBogotaAUtc(datos.inicioLocal);
  const fin = fechaHoraLocalBogotaAUtc(datos.finLocal);
  if (!inicio || !fin) {
    return true;
  }
  return inicio.getTime() < fin.getTime();
}

/** Formulario de bloqueo: fechas locales de Colombia, sin `miembroId`. */
export const esquemaBloqueoFormulario = z
  .object({
    inicioLocal: fechaHoraLocal,
    finLocal: fechaHoraLocal,
    motivo: motivoBloqueo,
  })
  .refine(rangoBloqueoValido, {
    error: MENSAJE_RANGO_BLOQUEO,
    path: ["finLocal"],
  });

export const esquemaNuevoBloqueo = z
  .object({
    miembroId: esquemaMiembroId,
    inicioLocal: fechaHoraLocal,
    finLocal: fechaHoraLocal,
    motivo: motivoBloqueo.transform((valor) =>
      valor && valor.length > 0 ? valor : null,
    ),
  })
  .refine(rangoBloqueoValido, {
    error: MENSAJE_RANGO_BLOQUEO,
    path: ["finLocal"],
  });

export const esquemaEliminarBloqueo = z.object({
  id: z.uuid({ error: "El bloqueo no es válido." }),
});

export type EntradaTramoFormulario = z.input<typeof esquemaTramoFormulario>;
export type DatosTramoFormulario = z.output<typeof esquemaTramoFormulario>;
export type EntradaBloqueoFormulario = z.input<typeof esquemaBloqueoFormulario>;
export type DatosBloqueoFormulario = z.output<typeof esquemaBloqueoFormulario>;
export type EntradaNuevoTramo = z.input<typeof esquemaNuevoTramo>;
export type DatosNuevoTramo = z.output<typeof esquemaNuevoTramo>;
export type EntradaEliminarTramo = z.input<typeof esquemaEliminarTramo>;
export type DatosEliminarTramo = z.output<typeof esquemaEliminarTramo>;
export type EntradaNuevoBloqueo = z.input<typeof esquemaNuevoBloqueo>;
export type DatosNuevoBloqueo = z.output<typeof esquemaNuevoBloqueo>;
export type EntradaEliminarBloqueo = z.input<typeof esquemaEliminarBloqueo>;
export type DatosEliminarBloqueo = z.output<typeof esquemaEliminarBloqueo>;
