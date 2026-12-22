import { z } from "zod";
import {
  esSlugReservado,
  normalizarSlug,
  SLUG_MAX_LONGITUD,
  SLUG_MIN_LONGITUD,
} from "@/config/slugs";

const PATRON_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const MENSAJE_NOMBRE = "Escribe un nombre de al menos 2 caracteres.";
const MENSAJE_NOMBRE_LARGO = "El nombre no puede superar 80 caracteres.";
const MENSAJE_CORREO = "Ingresa un correo válido.";
const MENSAJE_PASSWORD =
  "Usa entre 8 y 72 caracteres, con al menos una letra y un número.";

const correo = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, { error: "El correo es demasiado largo." })
  .pipe(z.email({ error: MENSAJE_CORREO }));

const passwordNueva = z
  .string()
  .min(8, { error: MENSAJE_PASSWORD })
  .max(72, { error: MENSAJE_PASSWORD })
  .regex(/[A-Za-z]/, { error: MENSAJE_PASSWORD })
  .regex(/[0-9]/, { error: MENSAJE_PASSWORD });

export const esquemaRegistro = z.object({
  nombre: z
    .string()
    .trim()
    .min(2, { error: MENSAJE_NOMBRE })
    .max(80, { error: MENSAJE_NOMBRE_LARGO }),
  email: correo,
  password: passwordNueva,
});

export const esquemaInicioSesion = z.object({
  email: correo,
  password: z.string().min(1, { error: "Ingresa tu contraseña." }),
});

const slug = z
  .string()
  .max(120, { error: "El enlace es demasiado largo." })
  .transform(normalizarSlug)
  .pipe(
    z
      .string()
      .min(SLUG_MIN_LONGITUD, {
        error: `El enlace debe tener al menos ${SLUG_MIN_LONGITUD} caracteres.`,
      })
      .max(SLUG_MAX_LONGITUD, {
        error: `El enlace no puede superar ${SLUG_MAX_LONGITUD} caracteres.`,
      })
      .regex(PATRON_SLUG, {
        error: "Usa solo letras minúsculas, números y guiones entre palabras.",
      })
      .refine((valor) => !esSlugReservado(valor), {
        error: "Ese enlace está reservado. Elige otro.",
      }),
  );

export const esquemaNegocio = z.object({
  nombre: z
    .string()
    .trim()
    .min(2, { error: MENSAJE_NOMBRE })
    .max(80, { error: MENSAJE_NOMBRE_LARGO }),
  slug,
});

/** Alta del negocio: exige aceptar los términos y la política vigentes. */
export const esquemaAltaNegocio = esquemaNegocio.extend({
  aceptaTerminos: z.boolean().refine((valor) => valor, {
    error: "Acepta los términos y la política de privacidad para continuar.",
  }),
});

export type EntradaRegistro = z.input<typeof esquemaRegistro>;
export type EntradaInicioSesion = z.input<typeof esquemaInicioSesion>;
export type EntradaAltaNegocio = z.input<typeof esquemaAltaNegocio>;

/** Devuelve solo rutas internas seguras; evita redirecciones externas. */
export function rutaInternaSegura(
  valor: unknown,
  porDefecto = "/onboarding",
): string {
  if (typeof valor !== "string") {
    return porDefecto;
  }
  const ruta = valor.trim();
  if (
    !ruta.startsWith("/") ||
    ruta.startsWith("//") ||
    ruta.includes("\\") ||
    /[\u0000-\u001f]/.test(ruta)
  ) {
    return porDefecto;
  }
  return ruta;
}
