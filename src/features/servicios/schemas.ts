import { z } from "zod";

const MENSAJE_DURACION =
  "Ingresa una duración en minutos mayor que 0 (número entero).";
const MENSAJE_PRECIO =
  "Ingresa un precio entero en pesos colombianos, sin decimales y mayor o igual a 0.";

/** Tope técnico para que `precio_centavos` quepa en el entero de Postgres. */
export const PRECIO_COP_MAX = Math.floor(2_147_483_647 / 100);

export const SERVICIO_NOMBRE_MIN = 2;
export const SERVICIO_NOMBRE_MAX = 80;
export const SERVICIO_DURACION_MAX = 2_147_483_647;

export const esquemaServicio = z.object({
  nombre: z
    .string({ error: "Escribe el nombre del servicio." })
    .trim()
    .min(SERVICIO_NOMBRE_MIN, {
      error: "Escribe un nombre de al menos 2 caracteres.",
    })
    .max(SERVICIO_NOMBRE_MAX, {
      error: "El nombre no puede superar 80 caracteres.",
    }),
  duracionMin: z
    .number({ error: MENSAJE_DURACION })
    .int({ error: MENSAJE_DURACION })
    .positive({ error: MENSAJE_DURACION })
    .max(SERVICIO_DURACION_MAX, { error: MENSAJE_DURACION }),
  precioCop: z
    .number({ error: MENSAJE_PRECIO })
    .int({ error: MENSAJE_PRECIO })
    .min(0, { error: MENSAJE_PRECIO })
    .max(PRECIO_COP_MAX, {
      error: "El precio supera el máximo permitido.",
    }),
});

const idServicio = z.uuid({ error: "El servicio no es válido." });

export const esquemaServicioEdicion = esquemaServicio.extend({
  id: idServicio,
});

export const esquemaEstadoServicio = z.object({
  id: idServicio,
  activo: z.boolean({ error: "El estado del servicio no es válido." }),
});

export type EntradaServicio = z.input<typeof esquemaServicio>;
export type DatosServicio = z.output<typeof esquemaServicio>;
export type EntradaServicioEdicion = z.input<typeof esquemaServicioEdicion>;
export type DatosServicioEdicion = z.output<typeof esquemaServicioEdicion>;
export type EntradaEstadoServicio = z.input<typeof esquemaEstadoServicio>;
export type DatosEstadoServicio = z.output<typeof esquemaEstadoServicio>;
