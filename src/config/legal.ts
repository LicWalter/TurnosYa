/**
 * Versión de la política y los términos que se muestran hoy. Se guarda con
 * cada autorización y debe coincidir con `private.version_politica()`: al
 * cambiar los textos se actualizan las dos en la misma entrega.
 */
export const VERSION_POLITICA = "2026-12-22";

/**
 * Datos del responsable del tratamiento. Son obligatorios para publicar y
 * todavía no están definidos; mientras falten, las páginas lo dicen.
 */
export const RESPONSABLE: {
  nombre: string | null;
  identificacion: string | null;
  correo: string | null;
} = { nombre: null, identificacion: null, correo: null };

/** Días entre pedir el borrado del negocio y ejecutarlo. */
export const DIAS_PARA_BORRAR = 30;
