"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { conUsuario } from "@/lib/db/tenant";
import { crearAdaptadorPush, esEndpointPushValido } from "@/lib/push";

const esquemaEndpoint = z.string().max(1000).refine(esEndpointPushValido);
const esquemaSuscripcion = z.object({
  endpoint: esquemaEndpoint,
  keys: z.object({
    p256dh: z.string().regex(/^[\w-]{80,100}={0,2}$/),
    auth: z.string().regex(/^[\w-]{20,30}={0,2}$/),
  }),
});

export type ResultadoPush = { ok: true } | { ok: false; mensaje: string };

const fallo = (mensaje: string): ResultadoPush => ({ ok: false, mensaje });
const REINTENTAR = "No pudimos activar los avisos. Inténtalo de nuevo.";

async function eliminar(userId: string, endpoint: string): Promise<void> {
  await conUsuario(userId, (db) =>
    db.execute(sql`select public.eliminar_push(${endpoint}::text)`),
  );
}

/** Guarda este dispositivo y le envía un aviso de prueba. */
export async function activarPush(entrada: unknown): Promise<ResultadoPush> {
  const datos = esquemaSuscripcion.safeParse(entrada);
  if (!datos.success) {
    return fallo("Este navegador no permite recibir avisos de TurnoYa.");
  }
  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return fallo("Solo el dueño puede activar los avisos.");
  }
  const { endpoint, keys } = datos.data;
  try {
    const filas = await conUsuario(usuario.id, (db) =>
      db.execute(
        sql`select public.registrar_push(${endpoint}::text, ${keys.p256dh}::text, ${keys.auth}::text) as ok`,
      ),
    );
    if (Array.from(filas as unknown as { ok: boolean }[])[0]?.ok !== true) {
      return fallo(REINTENTAR);
    }
    const prueba = await crearAdaptadorPush().enviar(
      { endpoint, ...keys },
      {
        etiqueta: "prueba",
        titulo: "Avisos activados",
        cuerpo: "Aquí verás las reservas nuevas y los cambios de tus clientes.",
      },
    );
    if (!prueba.ok) {
      await eliminar(usuario.id, endpoint);
      return fallo(REINTENTAR);
    }
    return { ok: true };
  } catch {
    return fallo(REINTENTAR);
  }
}

export async function desactivarPush(entrada: unknown): Promise<ResultadoPush> {
  const endpoint = esquemaEndpoint.safeParse(entrada);
  const { usuario } = await requerirContextoNegocio();
  if (endpoint.success) {
    try {
      await eliminar(usuario.id, endpoint.data);
    } catch {
      return fallo("No pudimos desactivar los avisos. Inténtalo de nuevo.");
    }
  }
  return { ok: true };
}
