import { cache } from "react";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { businesses, members } from "@/lib/db/schema";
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
  return { usuario, contexto };
}
