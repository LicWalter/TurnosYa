import {
  registrarFallo,
  registrarLatidoCron,
} from "@/lib/observabilidad/servidor";
import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { procesarNotificacionesDueno } from "@/features/notificaciones/procesar";
import { procesarPush } from "@/features/notificaciones/push";
import { procesarRecordatoriosPendientes } from "@/features/recordatorios/procesar";
import { procesarCobros } from "@/features/suscripcion/pagos/servicio";

const CABECERAS = { "Cache-Control": "no-store" };

function respuestaError(error: string, status: number): Response {
  return Response.json({ ok: false, error }, { status, headers: CABECERAS });
}

function autorizacionValida(
  encabezado: string | null,
  secreto: string,
): boolean {
  if (!encabezado) {
    return false;
  }
  const coincidencia = /^Bearer\s+(.+)$/i.exec(encabezado.trim());
  if (!coincidencia) {
    return false;
  }
  const recibido = createHash("sha256").update(coincidencia[1]).digest();
  const esperado = createHash("sha256").update(secreto).digest();
  return timingSafeEqual(recibido, esperado);
}

/**
 * Procesa recordatorios, avisos al dueño y cobros. Lo invoca `pg_cron` vía
 * `pg_net` cada 5 minutos con `Authorization: Bearer <CRON_SECRET>`.
 * Sin encabezado o con secreto incorrecto responde 401; si falta configurar
 * `CRON_SECRET` en el servidor responde 503 sin procesar la cola.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const autorizacion = request.headers.get("authorization");
  if (!autorizacion) {
    return respuestaError("no_autorizado", 401);
  }
  const secreto = process.env.CRON_SECRET?.trim() ?? "";
  if (!secreto) {
    return respuestaError("cron_no_configurado", 503);
  }
  if (!autorizacionValida(autorizacion, secreto)) {
    return respuestaError("no_autorizado", 401);
  }

  try {
    const resumen = await procesarRecordatoriosPendientes();
    const notificaciones = await procesarNotificacionesDueno();
    // Un fallo aquí no debe repetir ni ocultar los avisos ya enviados.
    const push = await procesarPush().catch((error: unknown) => {
      registrarFallo("cron_push", error);
      return "error" as const;
    });
    const pagos = await procesarCobros().catch((error: unknown) => {
      registrarFallo("cron_pagos", error);
      return "error" as const;
    });
    if (
      resumen.errores + resumen.fallidos > 0 ||
      notificaciones.errores + notificaciones.fallidas > 0 ||
      (push !== "error" && push.errores + push.fallidas > 0)
    ) {
      registrarFallo("cron_avisos_fallidos");
    }
    registrarLatidoCron(push !== "error" && pagos !== "error");
    return Response.json(
      { ok: true, ...resumen, notificaciones, push, pagos },
      { status: 200, headers: CABECERAS },
    );
  } catch (error) {
    registrarFallo("cron", error);
    registrarLatidoCron(false);
    return respuestaError("error_interno", 500);
  }
}
