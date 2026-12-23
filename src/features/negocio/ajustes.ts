"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { obtenerDerechos } from "@/features/suscripcion/derechos";
import { businesses } from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";
import { esquemaColorMarca } from "./marca";
import { requerirContextoNegocio } from "./queries";

export type ResultadoMarca = { ok: true } | { ok: false; mensaje: string };

/** Guarda el color de marca. Exige dueño y plan Pro vigente en el servidor. */
export async function guardarColorMarca(
  entrada: unknown,
): Promise<ResultadoMarca> {
  const datos = esquemaColorMarca.safeParse(entrada);
  if (!datos.success) {
    return { ok: false, mensaje: "Elige un color válido." };
  }
  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: "Solo el dueño puede cambiar la marca." };
  }
  try {
    const guardado = await conUsuario(usuario.id, async (db) => {
      const derechos = await obtenerDerechos(db, contexto.negocioId);
      if (!derechos.marcaPersonalizada) {
        return false;
      }
      await db
        .update(businesses)
        .set({ colorMarca: datos.data.color })
        .where(eq(businesses.id, contexto.negocioId));
      return true;
    });
    if (!guardado) {
      return {
        ok: false,
        mensaje: "El color de marca está incluido en el plan Pro.",
      };
    }
  } catch {
    return {
      ok: false,
      mensaje: "No pudimos guardar el color. Inténtalo de nuevo.",
    };
  }
  revalidatePath("/ajustes");
  return { ok: true };
}
