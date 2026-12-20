import { z } from "zod";
import { diferenciaDiasFechaLocal, esFechaLocalValida } from "@/lib/fechas";

const MENSAJE_FECHA =
  "Ingresa una fecha válida en formato AAAA-MM-DD (hora de Colombia).";
const MENSAJE_RANGO_FECHAS =
  "La fecha final debe ser igual o posterior a la fecha inicial.";

export const MAX_DIAS_CONSULTA_DISPONIBILIDAD = 60;

const fechaLocal = z
  .string({ error: MENSAJE_FECHA })
  .trim()
  .refine(esFechaLocalValida, { error: MENSAJE_FECHA });

const miembroId = z.uuid({ error: "El profesional no es válido." });
const servicioId = z.uuid({ error: "El servicio no es válido." });

/**
 * Consulta interna de disponibilidad. El rango se expresa en fechas locales
 * de Colombia; el servidor lo recorta además a `max_advance_days`.
 */
export const esquemaConsultaDisponibilidad = z
  .object({
    servicioId,
    miembroId: miembroId.optional(),
    desde: fechaLocal,
    hasta: fechaLocal,
  })
  .superRefine((datos, contexto) => {
    const diferencia = diferenciaDiasFechaLocal(datos.desde, datos.hasta);
    if (diferencia === null || diferencia < 0) {
      contexto.addIssue({
        code: "custom",
        message: MENSAJE_RANGO_FECHAS,
        path: ["hasta"],
      });
      return;
    }
    if (diferencia >= MAX_DIAS_CONSULTA_DISPONIBILIDAD) {
      contexto.addIssue({
        code: "custom",
        message: `Puedes consultar como máximo ${MAX_DIAS_CONSULTA_DISPONIBILIDAD} días.`,
        path: ["hasta"],
      });
    }
  });

export type ConsultaDisponibilidad = z.infer<
  typeof esquemaConsultaDisponibilidad
>;

/** Datos mínimos de un servicio para calcular huecos. */
export const esquemaServicioReservable = z.object({
  id: servicioId,
  duracionMin: z
    .number({ error: "La duración del servicio no es válida." })
    .int({ error: "La duración del servicio no es válida." })
    .positive({ error: "La duración del servicio debe ser mayor que cero." }),
});

/** Opciones del motor de disponibilidad (inyectables en pruebas). */
export const esquemaOpcionesDisponibilidad = z.object({
  ahora: z.date({ error: "La hora actual no es válida." }),
  pasoMinutos: z
    .number({ error: "El paso entre huecos no es válido." })
    .int({ error: "El paso entre huecos no es válido." })
    .positive({ error: "El paso entre huecos debe ser mayor que cero." }),
  antelacionMinimaMinutos: z
    .number({ error: "La antelación mínima no es válida." })
    .int({ error: "La antelación mínima no es válida." })
    .nonnegative({ error: "La antelación mínima no puede ser negativa." }),
  maximoDiasAdelanto: z
    .number({ error: "El máximo de días de adelanto no es válido." })
    .int({ error: "El máximo de días de adelanto no es válido." })
    .positive({
      error: "El máximo de días de adelanto debe ser mayor que cero.",
    }),
});

export type OpcionesDisponibilidadEntrada = z.infer<
  typeof esquemaOpcionesDisponibilidad
>;
