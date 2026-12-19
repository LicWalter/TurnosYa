/**
 * Lista unica de slugs reservados para rutas de la aplicacion.
 *
 * Cualquier ruta de primer nivel que exista o este prevista en el plan no
 * puede usarse como slug de negocio. Las rutas estaticas de Next.js tienen
 * prioridad sobre el segmento publico `/[slug]`, pero reservarlos evita
 * colisiones y enlaces ambiguos.
 */
export const SLUG_MIN_LONGITUD = 3;
export const SLUG_MAX_LONGITUD = 48;

export const SLUGS_RESERVADOS = [
  "aceptar-invitacion",
  "admin",
  "agenda",
  "ajustes",
  "api",
  "auth",
  "ayuda",
  "cita",
  "citas",
  "clientes",
  "contacto",
  "cuenta",
  "dashboard",
  "entrar",
  "equipo",
  "favicon",
  "icons",
  "iconos",
  "login",
  "logout",
  "manifest",
  "mas",
  "nosotros",
  "offline",
  "onboarding",
  "panel",
  "planes",
  "precios",
  "privacidad",
  "public",
  "publico",
  "recuperar",
  "registro",
  "reportes",
  "reservar",
  "robots",
  "salir",
  "servicios",
  "sitemap",
  "soporte",
  "sw",
  "terminos",
  "turnos",
] as const;

const CONJUNTO_SLUGS_RESERVADOS = new Set<string>(SLUGS_RESERVADOS);

export function esSlugReservado(slug: string): boolean {
  return CONJUNTO_SLUGS_RESERVADOS.has(slug);
}

/**
 * Convierte texto libre en un slug compatible con la base:
 * minusculas, sin tildes, separado por un solo guion y sin guiones extremos.
 */
export function normalizarSlug(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX_LONGITUD)
    .replace(/-+$/g, "");
}
