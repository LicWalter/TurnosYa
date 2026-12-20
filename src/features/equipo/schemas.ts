import { z } from "zod";

export const MIEMBRO_NOMBRE_MIN = 2;
export const MIEMBRO_NOMBRE_MAX = 80;
export const MAX_SERVICIOS_ASIGNABLES = 200;

const MENSAJE_NOMBRE = "Escribe un nombre de al menos 2 caracteres.";
const MENSAJE_NOMBRE_LARGO = "El nombre no puede superar 80 caracteres.";
const MENSAJE_CORREO = "Ingresa un correo válido.";
const MENSAJE_PASSWORD =
  "Usa entre 8 y 72 caracteres, con al menos una letra y un número.";

const correo = z
  .string({ error: MENSAJE_CORREO })
  .trim()
  .toLowerCase()
  .max(254, { error: "El correo es demasiado largo." })
  .pipe(z.email({ error: MENSAJE_CORREO }));

const nombre = z
  .string({ error: MENSAJE_NOMBRE })
  .trim()
  .min(MIEMBRO_NOMBRE_MIN, { error: MENSAJE_NOMBRE })
  .max(MIEMBRO_NOMBRE_MAX, { error: MENSAJE_NOMBRE_LARGO });

const idMiembro = z.uuid({ error: "El miembro no es válido." });

export const esquemaInvitacion = z.object({
  nombre,
  correo,
});

export const esquemaActualizacionMiembro = z.object({
  id: idMiembro,
  nombre,
  activo: z.boolean({ error: "El estado del miembro no es válido." }),
  esAtendible: z.boolean({
    error: "La opción de atender citas no es válida.",
  }),
  serviceIds: z
    .array(z.uuid({ error: "Los servicios seleccionados no son válidos." }), {
      error: "Los servicios seleccionados no son válidos.",
    })
    .max(MAX_SERVICIOS_ASIGNABLES, {
      error: "No puedes asignar más de 200 servicios a un miembro.",
    })
    .transform((ids) => Array.from(new Set(ids))),
});

export const esquemaCancelarInvitacion = z.object({
  id: idMiembro,
});

const passwordNueva = z
  .string({ error: MENSAJE_PASSWORD })
  .min(8, { error: MENSAJE_PASSWORD })
  .max(72, { error: MENSAJE_PASSWORD })
  .regex(/[A-Za-z]/, { error: MENSAJE_PASSWORD })
  .regex(/[0-9]/, { error: MENSAJE_PASSWORD });

export const esquemaAceptarInvitacion = z
  .object({
    memberId: z.uuid({ error: "La invitación no es válida." }),
    password: passwordNueva,
    confirmacionPassword: z.string({
      error: "Repite la contraseña.",
    }),
  })
  .refine((datos) => datos.password === datos.confirmacionPassword, {
    error: "Las contraseñas no coinciden.",
    path: ["confirmacionPassword"],
  });

export type EntradaInvitacion = z.input<typeof esquemaInvitacion>;
export type DatosInvitacion = z.output<typeof esquemaInvitacion>;
export type EntradaActualizacionMiembro = z.input<
  typeof esquemaActualizacionMiembro
>;
export type DatosActualizacionMiembro = z.output<
  typeof esquemaActualizacionMiembro
>;
export type EntradaCancelarInvitacion = z.input<
  typeof esquemaCancelarInvitacion
>;
export type DatosCancelarInvitacion = z.output<
  typeof esquemaCancelarInvitacion
>;
export type EntradaAceptarInvitacion = z.input<typeof esquemaAceptarInvitacion>;
export type DatosAceptarInvitacion = z.output<typeof esquemaAceptarInvitacion>;
