/**
 * Límites iniciales por plan del MVP.
 *
 * `subscriptions` es la única fuente del plan y estado; esta configuración
 * solo traduce el plan a derechos. La validación real se hará siempre en
 * servidor con `obtenerDerechos(businessId)` (Fase 6/18); nunca en cliente.
 *
 * - Profesional = miembro activo con `es_atendible = true`.
 * - El dueño puede ser atendible y entonces cuenta como profesional.
 * - `null` en `maxCitasMes` significa citas ilimitadas.
 * - Los precios no se fijan aquí hasta validar tarifas y pasarela (Fase 19).
 */
export const PLANES_MVP = ["gratis", "basico", "pro"] as const;
export type Plan = (typeof PLANES_MVP)[number];

export const ESTADOS_SUSCRIPCION = [
  "prueba",
  "activa",
  "gracia",
  "vencida",
  "cancelada",
] as const;
export type EstadoSuscripcion = (typeof ESTADOS_SUSCRIPCION)[number];

/** Días en que un plan pago sigue vigente después de vencer su periodo. */
export const DIAS_GRACIA = 5;

export const CANALES_RECORDATORIO_MVP = ["correo", "whatsapp"] as const;
export type CanalRecordatorio = (typeof CANALES_RECORDATORIO_MVP)[number];

export interface DerechosPlan {
  plan: Plan;
  etiqueta: string;
  maxProfesionales: number;
  maxCitasMes: number | null;
  canalesRecordatorio: readonly CanalRecordatorio[];
  reportesCompletos: boolean;
  marcaPersonalizada: boolean;
}

export const DERECHOS_POR_PLAN: Record<Plan, DerechosPlan> = {
  gratis: {
    plan: "gratis",
    etiqueta: "Gratis",
    maxProfesionales: 1,
    maxCitasMes: 30,
    canalesRecordatorio: ["correo"],
    reportesCompletos: false,
    marcaPersonalizada: false,
  },
  basico: {
    plan: "basico",
    etiqueta: "Básico",
    maxProfesionales: 2,
    maxCitasMes: null,
    canalesRecordatorio: ["correo", "whatsapp"],
    reportesCompletos: false,
    marcaPersonalizada: false,
  },
  pro: {
    plan: "pro",
    etiqueta: "Pro",
    maxProfesionales: 8,
    maxCitasMes: null,
    canalesRecordatorio: ["correo", "whatsapp"],
    reportesCompletos: true,
    marcaPersonalizada: true,
  },
};
