"use server";

import { redirect } from "next/navigation";
import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { DIAS_PARA_BORRAR } from "@/config/legal";
import { requerirUsuarioActual } from "@/features/auth/queries";
import { appointments, businesses } from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";
import { obtenerContextoNegocio, requerirContextoNegocio } from "./queries";

export type ResultadoEliminacion =
  { ok: true } | { ok: false; mensaje: string };

const ERROR_GUARDAR =
  "No pudimos completar el cambio. Revisa tu conexión e inténtalo de nuevo.";

const esquemaConfirmacion = z.object({
  confirmacion: z.string().trim().toLowerCase().max(60),
});

/**
 * Cierra el negocio de la sesión y programa su borrado. Las citas futuras se
 * cancelan en la misma transacción; el trigger existente anula sus avisos.
 */
export async function solicitarEliminacionNegocio(
  entrada: unknown,
): Promise<ResultadoEliminacion> {
  const datos = esquemaConfirmacion.safeParse(entrada);
  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: "Solo el dueño puede eliminar el negocio." };
  }
  if (!datos.success || datos.data.confirmacion !== contexto.slug) {
    return {
      ok: false,
      mensaje: `Escribe ${contexto.slug} para confirmar.`,
    };
  }
  try {
    const ahora = new Date();
    await conUsuario(usuario.id, async (db) => {
      await db
        .update(businesses)
        .set({
          eliminarDespuesDe: new Date(
            ahora.getTime() + DIAS_PARA_BORRAR * 86_400_000,
          ),
        })
        .where(eq(businesses.id, contexto.negocioId));
      await db
        .update(appointments)
        .set({ estado: "cancelada" })
        .where(
          and(
            eq(appointments.businessId, contexto.negocioId),
            eq(appointments.estado, "confirmada"),
            gt(appointments.inicio, ahora),
          ),
        );
    });
  } catch {
    return { ok: false, mensaje: ERROR_GUARDAR };
  }
  return { ok: true };
}

/** Detiene el borrado dentro del plazo. Las citas canceladas no vuelven. */
export async function conservarNegocio(): Promise<ResultadoEliminacion> {
  const usuario = await requerirUsuarioActual();
  const contexto = await obtenerContextoNegocio(usuario.id);
  if (!contexto) {
    redirect("/onboarding");
  }
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: "Solo el dueño puede conservar el negocio." };
  }
  try {
    await conUsuario(usuario.id, (db) =>
      db
        .update(businesses)
        .set({ eliminarDespuesDe: null })
        .where(eq(businesses.id, contexto.negocioId)),
    );
  } catch {
    return { ok: false, mensaje: ERROR_GUARDAR };
  }
  return { ok: true };
}
