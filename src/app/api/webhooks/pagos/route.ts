import { registrarFallo } from "@/lib/observabilidad/servidor";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { registrarEventoPago } from "@/features/suscripcion/pagos/servicio";
import {
  crearAdaptadorPagos,
  obtenerConfigPagos,
  verificarEventoPago,
} from "@/lib/pagos";

const CABECERAS = { "Cache-Control": "no-store" };

function responder(cuerpo: Record<string, unknown>, status = 200): Response {
  return Response.json(cuerpo, { status, headers: CABECERAS });
}

const esquemaDatos = z.object({
  transaction: z.object({ id: z.string().min(1).max(100) }),
});

/**
 * Eventos de Wompi. La firma solo cubre algunos campos (la referencia no), así
 * que el evento sirve de aviso: el estado, el monto y la referencia se leen de
 * la API. Si esa consulta falla se responde 502 y Wompi reintenta.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const secreto = process.env.WOMPI_EVENTS_SECRET?.trim() ?? "";
  const config = obtenerConfigPagos();
  if (!config || !secreto) {
    return responder({ ok: false, error: "pagos_no_configurado" }, 503);
  }
  const evento = verificarEventoPago(
    await request.json().catch(() => null),
    secreto,
  );
  if (!evento) {
    return responder({ ok: false, error: "firma_invalida" }, 403);
  }
  const datos = esquemaDatos.safeParse(evento.data);
  if (evento.event !== "transaction.updated" || !datos.success) {
    return responder({ ok: true, resultado: "ignorado" });
  }
  try {
    const transaccion = await crearAdaptadorPagos(config).consultar(
      datos.data.transaction.id,
    );
    if (!transaccion) {
      return responder({ ok: false, error: "consulta_fallida" }, 502);
    }
    if (transaccion.estado === "pendiente") {
      return responder({ ok: true, resultado: "pendiente" });
    }
    const resultado = await registrarEventoPago(evento.event, transaccion);
    return responder({ ok: true, resultado });
  } catch (error) {
    registrarFallo("webhook_pagos", error);
    return responder({ ok: false, error: "error_interno" }, 500);
  }
}
