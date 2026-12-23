import { registrarFallo } from "@/lib/observabilidad/servidor";
import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  mapearBotonWhatsapp,
  procesarEventoWhatsapp,
} from "@/features/recordatorios/whatsapp";
import { conWebhooks } from "@/lib/db/tenant";
import { hashTokenWhatsapp, verificarFirmaWhatsapp } from "@/lib/whatsapp";

const CABECERAS = { "Cache-Control": "no-store" };

function respuestaError(error: string, status: number): Response {
  return Response.json({ ok: false, error }, { status, headers: CABECERAS });
}

const esquemaMensaje = z
  .object({
    id: z.string().min(1),
    type: z.string().min(1),
    timestamp: z.string().optional(),
    button: z
      .object({
        payload: z.string().min(1),
        text: z.string().optional(),
      })
      .optional(),
    interactive: z
      .object({
        button_reply: z
          .object({
            id: z.string().min(1),
            title: z.string().optional(),
          })
          .optional(),
      })
      .optional(),
  })
  .passthrough();

const esquemaWebhook = z
  .object({
    object: z.literal("whatsapp_business_account"),
    entry: z.array(
      z
        .object({
          changes: z.array(
            z
              .object({
                value: z
                  .object({
                    messages: z.array(z.unknown()).optional(),
                  })
                  .passthrough(),
              })
              .passthrough(),
          ),
        })
        .passthrough(),
    ),
  })
  .passthrough();

type MensajeWebhook = z.infer<typeof esquemaMensaje>;

function extraerPayloadBoton(mensaje: MensajeWebhook): string | null {
  if (mensaje.type === "button" && mensaje.button) {
    return mensaje.button.payload;
  }
  if (mensaje.type === "interactive" && mensaje.interactive?.button_reply) {
    return mensaje.interactive.button_reply.id;
  }
  return null;
}

/**
 * Verificación del webhook de Meta: responde el `hub.challenge` en texto
 * plano solo si `hub.mode=subscribe` y el token coincide con
 * `WHATSAPP_VERIFY_TOKEN`.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const esperado = process.env.WHATSAPP_VERIFY_TOKEN?.trim() ?? "";
  if (!esperado) {
    return respuestaError("whatsapp_no_configurado", 503);
  }
  const params = request.nextUrl.searchParams;
  const modo = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const reto = params.get("hub.challenge");
  if (modo !== "subscribe" || !token || token !== esperado || !reto) {
    return respuestaError("verificacion_invalida", 403);
  }
  return new Response(reto, {
    status: 200,
    headers: { ...CABECERAS, "Content-Type": "text/plain; charset=utf-8" },
  });
}

/**
 * Recibe eventos de WhatsApp Cloud API. Verifica la firma
 * `X-Hub-Signature-256` sobre el cuerpo crudo antes de tocar la base de datos,
 * registra cada botón en `webhook_events` y aplica Confirmar/Cancelar de forma
 * idempotente. Los eventos repetidos no duplican efectos. No se registran
 * teléfonos, tokens en claro ni el payload completo.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const secreto = process.env.WHATSAPP_APP_SECRET?.trim() ?? "";
  if (!secreto) {
    return respuestaError("whatsapp_no_configurado", 503);
  }

  const firma = request.headers.get("x-hub-signature-256");
  if (!firma) {
    return respuestaError("firma_ausente", 401);
  }

  let cuerpo: string;
  try {
    cuerpo = await request.text();
  } catch {
    return respuestaError("cuerpo_invalido", 400);
  }
  if (!verificarFirmaWhatsapp(cuerpo, firma, secreto)) {
    return respuestaError("firma_invalida", 403);
  }

  let json: unknown;
  try {
    json = JSON.parse(cuerpo);
  } catch {
    return respuestaError("json_invalido", 400);
  }
  const validado = esquemaWebhook.safeParse(json);
  if (!validado.success) {
    return respuestaError("payload_invalido", 400);
  }

  const botones: Array<{ id: string; tipo: string; payload: string }> = [];
  for (const entry of validado.data.entry) {
    for (const change of entry.changes) {
      for (const crudo of change.value.messages ?? []) {
        const mensaje = esquemaMensaje.safeParse(crudo);
        if (!mensaje.success) {
          continue;
        }
        const payload = extraerPayloadBoton(mensaje.data);
        if (!payload) {
          continue;
        }
        botones.push({
          id: mensaje.data.id,
          tipo: mensaje.data.type,
          payload,
        });
      }
    }
  }

  if (botones.length === 0) {
    return Response.json(
      { ok: true, procesados: 0, repetidos: 0, ignorados: 0 },
      { status: 200, headers: CABECERAS },
    );
  }

  let procesados = 0;
  let repetidos = 0;
  let ignorados = 0;
  try {
    for (const boton of botones) {
      const mapeado = mapearBotonWhatsapp(boton.payload);
      const resultado = await conWebhooks((db) =>
        procesarEventoWhatsapp(db, {
          eventoId: boton.id,
          tipo: boton.tipo,
          payload: {
            tipo: boton.tipo,
            accion: mapeado?.accion ?? null,
          },
          accion: mapeado?.accion ?? null,
          tokenHash: mapeado ? hashTokenWhatsapp(mapeado.token) : null,
          ahora: new Date(),
        }),
      );
      if (resultado.repetido) {
        repetidos += 1;
      } else {
        procesados += 1;
      }
      if (!resultado.ok) {
        ignorados += 1;
      }
    }
  } catch (error) {
    registrarFallo("webhook_whatsapp", error);
    return respuestaError("error_interno", 500);
  }

  return Response.json(
    { ok: true, procesados, repetidos, ignorados },
    { status: 200, headers: CABECERAS },
  );
}
