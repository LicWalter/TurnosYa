import type { Plan } from "./planes";

/**
 * Precio mensual en COP del documento de producto («precio sugerido»). Es
 * informativo: el cobro y la tarifa definitiva llegan con la pasarela (Fase 19).
 */
export const PRECIO_MENSUAL_COP: Record<Plan, number> = {
  gratis: 0,
  basico: 25_000,
  pro: 45_000,
};
