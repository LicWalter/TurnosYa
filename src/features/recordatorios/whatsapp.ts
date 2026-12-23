import { sql } from "drizzle-orm";
import { z } from "zod";
import type { BaseDatos } from "@/lib/db";
import { formatearFechaHoraBogota } from "@/lib/fechas";
import { construirEnlaceGestion } from "@/features/reservas/enlace";
import { normalizarTelefonoColombiano } from "@/lib/telefono";
import type { MensajeWhatsapp } from "@/lib/whatsapp";
import type { RecordatorioReclamado, TipoRecordatorio } from "./schemas";

/**
 * Plantillas y mensajes de WhatsApp de los recordatorios.
 *
 * Las plantillas deben estar aprobadas por Meta y su texto/orden de
 * parámetros se documenta en `docs/PLANTILLAS-WHATSAPP.md`, fuera del código.
 * Los nombres y el idioma se pueden ajustar con variables de entorno para que
 * staging use exactamente la plantilla aprobada.
 */

const PLANTILLAS_POR_DEFECTO: Record<TipoRecordatorio, string> = {
  confirmacion: "turnoya_confirmacion",
  "24h": "turnoya_recordatorio_24h",
  "2h": "turnoya_recordatorio_2h",
};

const VARIABLES_PLANTILLA: Record<TipoRecordatorio, string> = {
  confirmacion: "WHATSAPP_PLANTILLA_CONFIRMACION",
  "24h": "WHATSAPP_PLANTILLA_24H",
  "2h": "WHATSAPP_PLANTILLA_2H",
};

const IDIOMA_POR_DEFECTO = "es_CO";
/** Meta no admite parámetros vacíos. */
const SIN_ENLACE_GESTION = "escríbele al negocio";

/** Nombre de plantilla aprobada para el tipo de recordatorio. */
export function obtenerPlantillaWhatsapp(tipo: TipoRecordatorio): string {
  const configurada = process.env[VARIABLES_PLANTILLA[tipo]]?.trim();
  return configurada && configurada.length > 0
    ? configurada
    : PLANTILLAS_POR_DEFECTO[tipo];
}

/** Código de idioma de la plantilla; debe coincidir con el aprobado en Meta. */
export function obtenerIdiomaPlantillaWhatsapp(): string {
  const configurado = process.env.WHATSAPP_IDIOMA_PLANTILLA?.trim();
  return configurado && configurado.length > 0
    ? configurado
    : IDIOMA_POR_DEFECTO;
}

function nombreParaSaludo(nombre: string): string {
  const limpio = nombre.trim();
  return limpio.length > 0 ? limpio : "cliente";
}

/**
 * Construye el mensaje de plantilla con los seis parámetros del cuerpo y los
 * dos botones de respuesta rápida. El token opaco viaja en el payload del
 * botón, nunca el id interno de la cita.
 */
export function construirMensajeWhatsappRecordatorio(
  recordatorio: RecordatorioReclamado,
  token: string,
): MensajeWhatsapp | null {
  if (!recordatorio.cliente_autoriza_whatsapp) {
    return null;
  }
  const telefono = normalizarTelefonoColombiano(recordatorio.cliente_telefono);
  if (!telefono) {
    return null;
  }
  if (!/^[0-9a-f]{64}$/.test(token)) {
    return null;
  }

  const fecha = formatearFechaHoraBogota(recordatorio.inicio);
  return {
    para: telefono,
    plantilla: obtenerPlantillaWhatsapp(recordatorio.tipo),
    idioma: obtenerIdiomaPlantillaWhatsapp(),
    parametrosCuerpo: [
      nombreParaSaludo(recordatorio.cliente_nombre),
      recordatorio.negocio_nombre,
      recordatorio.servicio_nombre,
      recordatorio.profesional_nombre,
      `${fecha} (hora de Colombia)`,
      construirEnlaceGestion(recordatorio.negocio_slug, token) ??
        SIN_ENLACE_GESTION,
    ],
    botones: [
      { id: `confirmar:${token}`, titulo: "Confirmar" },
      { id: `cancelar:${token}`, titulo: "Cancelar" },
    ],
  };
}

export type AccionBotonWhatsapp = "confirmar" | "cancelar";

export interface BotonWhatsappMapeado {
  accion: AccionBotonWhatsapp;
  token: string;
}

/**
 * Interpreta el payload de un botón de plantilla. Solo acepta
 * `confirmar:<64 hex>` o `cancelar:<64 hex>`; cualquier otro formato se
 * ignora sin tocar la base de datos.
 */
export function mapearBotonWhatsapp(
  payload: string | null | undefined,
): BotonWhatsappMapeado | null {
  if (!payload) {
    return null;
  }
  const coincidencia = /^(confirmar|cancelar):([0-9a-f]{64})$/i.exec(
    payload.trim(),
  );
  if (!coincidencia) {
    return null;
  }
  return {
    accion: coincidencia[1].toLowerCase() as AccionBotonWhatsapp,
    token: coincidencia[2].toLowerCase(),
  };
}

const esquemaResultadoEventoWhatsapp = z.object({
  ok: z.boolean(),
  repetido: z.boolean().optional(),
  codigo: z.string().optional(),
  accion: z.string().optional(),
  estado: z.string().optional(),
});

export interface DatosEventoWhatsapp {
  eventoId: string;
  tipo: string;
  payload: Record<string, unknown>;
  accion: AccionBotonWhatsapp | null;
  tokenHash: string | null;
  ahora: Date;
}

export interface ResultadoEventoWhatsapp {
  ok: boolean;
  repetido: boolean;
  codigo?: string;
  accion?: string;
  estado?: string;
}

/**
 * Registra el evento y aplica la respuesta del botón en una sola transacción
 * mediante la RPC `public.procesar_evento_whatsapp`. Se ejecuta con el rol
 * interno `webhooks_worker`, que no tiene privilegios sobre tablas.
 */
export async function procesarEventoWhatsapp(
  db: BaseDatos,
  datos: DatosEventoWhatsapp,
): Promise<ResultadoEventoWhatsapp> {
  const resultado = await db.execute(
    sql`select public.procesar_evento_whatsapp(
      ${datos.eventoId}::text,
      ${datos.tipo}::text,
      ${JSON.stringify(datos.payload)}::jsonb,
      ${datos.accion}::text,
      ${datos.tokenHash}::text,
      ${datos.ahora.toISOString()}::timestamptz
    ) as resultado`,
  );
  const fila = Array.from(
    resultado as unknown as readonly { resultado: unknown }[],
  )[0];
  const validado = esquemaResultadoEventoWhatsapp.safeParse(fila?.resultado);
  if (!validado.success) {
    return { ok: false, repetido: false, codigo: "respuesta_invalida" };
  }
  return {
    ok: validado.data.ok,
    repetido: validado.data.repetido ?? false,
    ...(validado.data.codigo ? { codigo: validado.data.codigo } : {}),
    ...(validado.data.accion ? { accion: validado.data.accion } : {}),
    ...(validado.data.estado ? { estado: validado.data.estado } : {}),
  };
}
