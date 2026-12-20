import { eq } from "drizzle-orm";
import {
  DERECHOS_POR_PLAN,
  PLANES_MVP,
  type DerechosPlan,
  type Plan,
} from "@/config/planes";
import type { BaseDatos } from "@/lib/db";
import { subscriptions } from "@/lib/db/schema";

/**
 * Derechos efectivos del negocio según su suscripción.
 *
 * `DERECHOS_POR_PLAN` sigue siendo la fuente del mapeo plan -> límites. Las
 * reglas puras de esta sección se usan tanto en el servidor como en las
 * pruebas unitarias; la validación real se hace siempre en servidor con
 * `obtenerDerechos` o con el repositorio dentro de `conUsuario`.
 */

export interface MiembroParaLimite {
  userId: string | null;
  activo: boolean;
  esAtendible: boolean;
}

/** Verifica que el texto de plan de la base sea uno de los planes del MVP. */
export function esPlanMvp(valor: string): valor is Plan {
  return (PLANES_MVP as readonly string[]).includes(valor);
}

/** Traduce el plan almacenado a sus derechos. */
export function derivarDerechos(plan: Plan): DerechosPlan {
  return DERECHOS_POR_PLAN[plan];
}

/**
 * Profesional = miembro con cuenta vinculada (`user_id`), activo y con
 * `es_atendible = true`. Las invitaciones pendientes no ocupan cupo.
 */
export function esProfesionalActivo(miembro: MiembroParaLimite): boolean {
  return miembro.userId !== null && miembro.activo && miembro.esAtendible;
}

/** Cuenta solo miembros activos y atendibles; inactivos o no atendibles no suman. */
export function contarProfesionales(
  miembros: readonly MiembroParaLimite[],
): number {
  let total = 0;
  for (const miembro of miembros) {
    if (esProfesionalActivo(miembro)) {
      total += 1;
    }
  }
  return total;
}

/** El siguiente profesional solo cabe si hay cupo disponible en el plan. */
export function puedeAgregarProfesional(
  derechos: Pick<DerechosPlan, "maxProfesionales">,
  profesionalesActuales: number,
): boolean {
  return profesionalesActuales < derechos.maxProfesionales;
}

/**
 * Lee la suscripción del negocio con la conexión ya autenticada (RLS solo
 * permite al dueño leer la suscripción de su negocio). Debe llamarse dentro
 * de `conUsuario`; nunca confía en un plan enviado por el cliente.
 */
export async function obtenerDerechos(
  db: BaseDatos,
  negocioId: string,
): Promise<DerechosPlan> {
  const [fila] = await db
    .select({ plan: subscriptions.plan })
    .from(subscriptions)
    .where(eq(subscriptions.businessId, negocioId))
    .limit(1);

  if (!fila || !esPlanMvp(fila.plan)) {
    throw new Error("No se encontró un plan válido para el negocio.");
  }

  return derivarDerechos(fila.plan);
}
