"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { notifications } from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";

const esquemaIds = z.array(z.uuid()).min(1).max(50);

/** Marca como vistas solo las novedades que el dueño tenía en pantalla. */
export async function marcarNovedadesVistas(
  entrada: unknown,
): Promise<{ ok: boolean }> {
  const ids = esquemaIds.safeParse(entrada);
  if (!ids.success) {
    return { ok: false };
  }
  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false };
  }
  try {
    await conUsuario(usuario.id, (db) =>
      db
        .update(notifications)
        .set({ leidaEn: new Date() })
        .where(
          and(
            eq(notifications.businessId, contexto.negocioId),
            inArray(notifications.id, ids.data),
            isNull(notifications.leidaEn),
          ),
        ),
    );
  } catch {
    return { ok: false };
  }
  revalidatePath("/agenda");
  return { ok: true };
}
