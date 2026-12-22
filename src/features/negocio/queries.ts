import { cache } from "react";
import { redirect } from "next/navigation";
import { and, count, eq, gt } from "drizzle-orm";
import { appointments, businesses, members } from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";
import { requerirUsuarioActual } from "@/features/auth/queries";
import type { UsuarioSesion } from "@/features/auth/types";

export interface ContextoNegocio {
  miembroId: string;
  rol: "owner" | "staff";
  nombreMiembro: string;
  negocioId: string;
  nombreNegocio: string;
  slug: string;
  /** Fecha de borrado si el dueño pidió eliminar el negocio. */
  eliminarDespuesDe: Date | null;
}

/**
 * Membresia activa del usuario y su negocio. Las consultas pasan por
 * `conUsuario` (rol authenticated + claims + RLS); nunca por service_role.
 */
export const obtenerContextoNegocio = cache(
  async (userId: string): Promise<ContextoNegocio | null> => {
    return conUsuario(userId, async (db) => {
      const [fila] = await db
        .select({
          miembroId: members.id,
          rol: members.rol,
          nombreMiembro: members.nombre,
          negocioId: businesses.id,
          nombreNegocio: businesses.nombre,
          slug: businesses.slug,
          eliminarDespuesDe: businesses.eliminarDespuesDe,
        })
        .from(members)
        .innerJoin(businesses, eq(businesses.id, members.businessId))
        .where(and(eq(members.userId, userId), eq(members.activo, true)))
        .limit(1);

      if (!fila) {
        return null;
      }

      return {
        miembroId: fila.miembroId,
        rol: fila.rol === "owner" ? "owner" : "staff",
        nombreMiembro: fila.nombreMiembro,
        negocioId: fila.negocioId,
        nombreNegocio: fila.nombreNegocio,
        slug: fila.slug,
        eliminarDespuesDe: fila.eliminarDespuesDe,
      };
    });
  },
);

export interface SesionConNegocio {
  usuario: UsuarioSesion;
  contexto: ContextoNegocio;
}

/** Verificacion de sesion y negocio para el panel protegido. */
export async function requerirContextoNegocio(): Promise<SesionConNegocio> {
  const usuario: UsuarioSesion = await requerirUsuarioActual();
  const contexto = await obtenerContextoNegocio(usuario.id);
  if (!contexto) {
    redirect("/onboarding");
  }
  if (contexto.eliminarDespuesDe) {
    redirect("/cuenta");
  }
  return { usuario, contexto };
}

/** Citas confirmadas que se cancelarían al eliminar el negocio. */
export async function contarCitasFuturas({
  usuario,
  contexto,
}: SesionConNegocio): Promise<number> {
  const [fila] = await conUsuario(usuario.id, (db) =>
    db
      .select({ total: count() })
      .from(appointments)
      .where(
        and(
          eq(appointments.businessId, contexto.negocioId),
          eq(appointments.estado, "confirmada"),
          gt(appointments.inicio, new Date()),
        ),
      ),
  );
  return fila?.total ?? 0;
}
