import { z } from "zod";
import { esFechaLocalValida } from "@/lib/fechas";
import { PRECIO_COP_MAX } from "@/features/servicios/schemas";
import { ESTADOS_CITA, VISTAS_AGENDA } from "./types";

const MENSAJE_PRECIO_FINAL =
  "Ingresa un precio final entero en pesos colombianos, sin decimales y mayor o igual a 0.";

export const esquemaConsultaAgenda = z.object({
  fecha: z
    .string({ error: "La fecha de la agenda no es válida." })
    .refine(esFechaLocalValida, {
      error: "La fecha de la agenda no es válida.",
    }),
  vista: z.enum(VISTAS_AGENDA, {
    error: "La vista de la agenda no es válida.",
  }),
});

export const esquemaCambioEstadoCita = z
  .object({
    id: z.uuid({ error: "La cita indicada no es válida." }),
    estado: z.enum(ESTADOS_CITA, {
      error: "El estado de la cita no es válido.",
    }),
    precioFinalCop: z
      .number({ error: MENSAJE_PRECIO_FINAL })
      .int({ error: MENSAJE_PRECIO_FINAL })
      .min(0, { error: MENSAJE_PRECIO_FINAL })
      .max(PRECIO_COP_MAX, {
        error: "El precio final supera el máximo permitido.",
      })
      .optional(),
  })
  .superRefine((datos, ctx) => {
    if (datos.estado !== "atendida" && datos.precioFinalCop !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["precioFinalCop"],
        message:
          "Solo puedes indicar un precio final al marcar la cita como atendida.",
      });
    }
  });

export type EntradaConsultaAgenda = z.input<typeof esquemaConsultaAgenda>;
export type DatosConsultaAgenda = z.output<typeof esquemaConsultaAgenda>;
export type EntradaCambioEstadoCita = z.input<typeof esquemaCambioEstadoCita>;
export type DatosCambioEstadoCita = z.output<typeof esquemaCambioEstadoCita>;
