/**
 * Valores iniciales de reservas para el MVP (Colombia).
 *
 * Los valores son deliberadamente conservadores y centralizados: la Fase 8
 * los usará en el motor de disponibilidad y se podrán mover a configuración
 * por negocio (columnas de `businesses`) sin cambiar la arquitectura.
 */
export const ZONA_HORARIA_MVP = "America/Bogota" as const;
export const MONEDA_MVP = "COP" as const;
export const PREFIJO_TELEFONO_MVP = "+57" as const;

export const RESERVAS_MVP = {
  zonaHoraria: ZONA_HORARIA_MVP,
  moneda: MONEDA_MVP,
  prefijoTelefono: PREFIJO_TELEFONO_MVP,
  /** Paso mínimo entre huecos ofrecidos. */
  pasoMinutos: 15,
  /** Antelación mínima para reservar desde "ahora". */
  antelacionMinimaMinutos: 30,
  /** Máximo de días hacia adelante que se pueden consultar/reservar. */
  maximoDiasAdelanto: 60,
  /** Sin buffers entre citas en el MVP. */
  bufferMinutos: 0,
} as const;

export type ZonaHoraria = typeof ZONA_HORARIA_MVP;
export type Moneda = typeof MONEDA_MVP;
export type ConfiguracionReservas = typeof RESERVAS_MVP;
