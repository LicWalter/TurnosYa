"use server";

import { revalidatePath } from "next/cache";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { obtenerConfigPagos } from "@/lib/pagos";
import { cancelarRenovacion, esquemaPlanPago, iniciarPrueba } from "./servicio";

export type ResultadoPlan = { ok: true } | { ok: false; mensaje: string };

const SOLO_DUENO = "Solo el dueño puede cambiar el plan.";
const ERROR_GUARDAR =
  "No pudimos completar el cambio. Revisa tu conexión e inténtalo de nuevo.";

/** Empieza la prueba de 14 días. No pide tarjeta y se usa una sola vez. */
export async function empezarPrueba(plan: unknown): Promise<ResultadoPlan> {
  const { contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: SOLO_DUENO };
  }
  const elegido = esquemaPlanPago.safeParse(plan);
  if (!elegido.success || !obtenerConfigPagos()) {
    return { ok: false, mensaje: "Este plan no está disponible ahora." };
  }
  try {
    const resultado = await iniciarPrueba(
      contexto.negocioId,
      elegido.data,
      new Date(),
    );
    if (resultado !== "ok") {
      return {
        ok: false,
        mensaje: "La prueba gratis solo se puede usar una vez.",
      };
    }
  } catch {
    return { ok: false, mensaje: ERROR_GUARDAR };
  }
  revalidatePath("/ajustes/plan");
  return { ok: true };
}

/** Cancela la renovación y olvida la tarjeta. El plan sigue hasta su fecha. */
export async function cancelarPlan(): Promise<ResultadoPlan> {
  const { contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: SOLO_DUENO };
  }
  try {
    if ((await cancelarRenovacion(contexto.negocioId)) !== "ok") {
      return { ok: false, mensaje: "No hay una suscripción por cancelar." };
    }
  } catch {
    return { ok: false, mensaje: ERROR_GUARDAR };
  }
  revalidatePath("/ajustes/plan");
  return { ok: true };
}
