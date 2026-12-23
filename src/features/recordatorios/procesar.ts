import { sql } from "drizzle-orm";
import type { BaseDatos } from "@/lib/db";
import { conRecordatorios } from "@/lib/db/tenant";
import {
  adaptadorCorreoPorDefecto,
  type AdaptadorCorreo,
  type ResultadoEnvioCorreo,
} from "@/lib/email";
import { normalizarTelefonoColombiano } from "@/lib/telefono";
import {
  adaptadorWhatsappPorDefecto,
  generarTokenWhatsapp,
  hashTokenWhatsapp,
  whatsappHabilitado,
  type AdaptadorWhatsapp,
  type ResultadoEnvioWhatsapp,
} from "@/lib/whatsapp";
import { construirEnlaceGestion } from "@/features/reservas/enlace";
import { construirMensajeCorreoRecordatorio } from "./canales";
import {
  esquemaRecordatorioReclamado,
  LOTE_RECORDATORIOS_POR_DEFECTO,
  MAX_LOTE_RECORDATORIOS,
  type RecordatorioReclamado,
} from "./schemas";
import { construirMensajeWhatsappRecordatorio } from "./whatsapp";

/**
 * Procesamiento de la cola de recordatorios (correo y WhatsApp).
 *
 * Política de reintentos: hasta 4 intentos en total. Si un envío falla de
 * forma reintentable, vuelve a `programado` con espera de 5, 15 y 60 minutos
 * según el intento fallido. Un fallo no reintentable o el cuarto intento deja
 * la fila en `fallido` sin `proximo_intento`. Los fallos de una fila nunca
 * interrumpen el resto del lote.
 *
 * WhatsApp solo se intenta en planes pagos, con `WHATSAPP_ENABLED=true` y
 * consentimiento del cliente. Si se omite o falla definitivamente y el cliente
 * tiene correo, se programa un correo de respaldo inmediato para el mismo
 * tipo de aviso.
 */

export const MAX_INTENTOS_RECORDATORIO = 4;
export const ESPERAS_REINTENTO_MINUTOS = [5, 15, 60] as const;
const MS_POR_MINUTO = 60_000;

export type ResultadoReintento =
  | { estado: "programado"; proximoIntento: Date }
  | { estado: "fallido"; proximoIntento: null };

export function calcularReintento(
  intentos: number,
  ahora: Date,
  reintentable: boolean,
): ResultadoReintento {
  if (!reintentable || intentos >= MAX_INTENTOS_RECORDATORIO) {
    return { estado: "fallido", proximoIntento: null };
  }
  const indice = Math.min(
    Math.max(Math.trunc(intentos) - 1, 0),
    ESPERAS_REINTENTO_MINUTOS.length - 1,
  );
  const espera = ESPERAS_REINTENTO_MINUTOS[indice];
  return {
    estado: "programado",
    proximoIntento: new Date(ahora.getTime() + espera * MS_POR_MINUTO),
  };
}

function filaBooleana(resultado: unknown): boolean {
  const filas = Array.from(resultado as unknown as readonly { ok?: unknown }[]);
  return filas[0]?.ok === true;
}

export async function reclamarRecordatorios(
  db: BaseDatos,
  ahora: Date,
  limite: number,
): Promise<RecordatorioReclamado[]> {
  const resultado = await db.execute(
    sql`select * from public.reclamar_recordatorios(
      ${ahora.toISOString()}::timestamptz,
      ${limite}::integer
    )`,
  );
  const filas = Array.from(resultado as unknown as readonly unknown[]);
  return filas.map((fila) => esquemaRecordatorioReclamado.parse(fila));
}

export async function marcarRecordatorioEnviado(
  db: BaseDatos,
  id: string,
  ahora: Date,
): Promise<boolean> {
  const resultado = await db.execute(
    sql`select public.marcar_recordatorio_enviado(
      ${id}::uuid,
      ${ahora.toISOString()}::timestamptz
    ) as ok`,
  );
  return filaBooleana(resultado);
}

export async function marcarRecordatorioFallido(
  db: BaseDatos,
  id: string,
  error: string,
  proximoIntento: Date | null,
): Promise<boolean> {
  const resultado = await db.execute(
    sql`select public.marcar_recordatorio_fallido(
      ${id}::uuid,
      ${error}::text,
      ${proximoIntento ? proximoIntento.toISOString() : null}::timestamptz
    ) as ok`,
  );
  return filaBooleana(resultado);
}

export async function marcarRecordatorioOmitido(
  db: BaseDatos,
  id: string,
  motivo: string,
): Promise<boolean> {
  const resultado = await db.execute(
    sql`select public.marcar_recordatorio_omitido(
      ${id}::uuid,
      ${motivo}::text
    ) as ok`,
  );
  return filaBooleana(resultado);
}

export async function registrarTokenGestion(
  db: BaseDatos,
  id: string,
  tokenHash: string,
  ahora: Date,
): Promise<boolean> {
  const resultado = await db.execute(
    sql`select public.registrar_token_gestion(
      ${id}::uuid,
      ${tokenHash}::text,
      ${ahora.toISOString()}::timestamptz
    ) as ok`,
  );
  return filaBooleana(resultado);
}

export async function programarCorreoRespaldo(
  db: BaseDatos,
  id: string,
  ahora: Date,
): Promise<boolean> {
  const resultado = await db.execute(
    sql`select public.programar_correo_respaldo(
      ${id}::uuid,
      ${ahora.toISOString()}::timestamptz
    ) as ok`,
  );
  return filaBooleana(resultado);
}

export interface OpcionesProcesamiento {
  ahora?: Date;
  limite?: number;
  adaptador?: AdaptadorCorreo;
  adaptadorWhatsapp?: AdaptadorWhatsapp;
}

export interface ResumenProcesamiento {
  reclamados: number;
  enviados: number;
  reintentos: number;
  fallidos: number;
  omitidos: number;
  respaldos: number;
  errores: number;
}

function motivoOmitirWhatsapp(
  recordatorio: RecordatorioReclamado,
): string | null {
  if (!whatsappHabilitado()) {
    return "whatsapp_deshabilitado";
  }
  if (!recordatorio.cliente_autoriza_whatsapp) {
    return "sin_consentimiento_whatsapp";
  }
  if (!normalizarTelefonoColombiano(recordatorio.cliente_telefono)) {
    return "sin_whatsapp";
  }
  if (recordatorio.plan === "gratis") {
    return "plan_sin_whatsapp";
  }
  return null;
}

async function crearRespaldoCorreo(
  recordatorio: RecordatorioReclamado,
  ahora: Date,
  resumen: ResumenProcesamiento,
): Promise<void> {
  try {
    const creado = await conRecordatorios((db) =>
      programarCorreoRespaldo(db, recordatorio.id, ahora),
    );
    if (creado) {
      resumen.respaldos += 1;
    }
  } catch {
    resumen.errores += 1;
  }
}

async function omitirRecordatorioConRespaldo(
  recordatorio: RecordatorioReclamado,
  motivo: string,
  ahora: Date,
  resumen: ResumenProcesamiento,
): Promise<void> {
  try {
    const actualizado = await conRecordatorios((db) =>
      marcarRecordatorioOmitido(db, recordatorio.id, motivo),
    );
    if (!actualizado) {
      resumen.errores += 1;
      return;
    }
    resumen.omitidos += 1;
  } catch {
    resumen.errores += 1;
    return;
  }
  await crearRespaldoCorreo(recordatorio, ahora, resumen);
}

async function procesarRecordatorioWhatsapp(
  recordatorio: RecordatorioReclamado,
  ahora: Date,
  adaptador: AdaptadorWhatsapp,
  resumen: ResumenProcesamiento,
): Promise<void> {
  const motivo = motivoOmitirWhatsapp(recordatorio);
  if (motivo) {
    await omitirRecordatorioConRespaldo(recordatorio, motivo, ahora, resumen);
    return;
  }

  const token = generarTokenWhatsapp();
  const tokenHash = hashTokenWhatsapp(token);
  let tokenRegistrado = false;
  try {
    tokenRegistrado = await conRecordatorios((db) =>
      registrarTokenGestion(db, recordatorio.id, tokenHash, ahora),
    );
  } catch {
    resumen.errores += 1;
    return;
  }
  if (!tokenRegistrado) {
    await omitirRecordatorioConRespaldo(
      recordatorio,
      "token_no_registrado",
      ahora,
      resumen,
    );
    return;
  }

  const mensaje = construirMensajeWhatsappRecordatorio(recordatorio, token);
  if (!mensaje) {
    await omitirRecordatorioConRespaldo(
      recordatorio,
      "sin_whatsapp",
      ahora,
      resumen,
    );
    return;
  }

  let resultado: ResultadoEnvioWhatsapp;
  try {
    resultado = await adaptador.enviar(mensaje);
  } catch {
    resultado = { ok: false, codigo: "error_red", reintentable: true };
  }

  if (resultado.ok) {
    try {
      const actualizado = await conRecordatorios((db) =>
        marcarRecordatorioEnviado(db, recordatorio.id, ahora),
      );
      if (actualizado) {
        resumen.enviados += 1;
      } else {
        resumen.errores += 1;
      }
    } catch {
      resumen.errores += 1;
    }
    return;
  }

  const reintento = calcularReintento(
    recordatorio.intentos,
    ahora,
    resultado.reintentable,
  );
  if (reintento.estado === "programado") {
    resumen.reintentos += 1;
  } else {
    resumen.fallidos += 1;
  }

  let marcado = false;
  try {
    marcado = await conRecordatorios((db) =>
      marcarRecordatorioFallido(
        db,
        recordatorio.id,
        resultado.codigo,
        reintento.proximoIntento,
      ),
    );
  } catch {
    marcado = false;
  }
  if (!marcado) {
    resumen.errores += 1;
    return;
  }

  if (reintento.estado === "fallido") {
    await crearRespaldoCorreo(recordatorio, ahora, resumen);
  }
}

async function procesarRecordatorioCorreo(
  recordatorio: RecordatorioReclamado,
  ahora: Date,
  adaptador: AdaptadorCorreo,
  resumen: ResumenProcesamiento,
): Promise<void> {
  // Si el enlace no se puede registrar, el aviso sale igual pero sin enlace.
  let enlace: string | null = null;
  const token = generarTokenWhatsapp();
  const candidato = construirEnlaceGestion(recordatorio.negocio_slug, token);
  if (candidato) {
    try {
      const registrado = await conRecordatorios((db) =>
        registrarTokenGestion(
          db,
          recordatorio.id,
          hashTokenWhatsapp(token),
          ahora,
        ),
      );
      enlace = registrado ? candidato : null;
    } catch {
      enlace = null;
    }
  }

  const mensaje = construirMensajeCorreoRecordatorio(recordatorio, enlace);
  if (!mensaje) {
    try {
      const actualizado = await conRecordatorios((db) =>
        marcarRecordatorioOmitido(db, recordatorio.id, "sin_correo"),
      );
      if (actualizado) {
        resumen.omitidos += 1;
      } else {
        resumen.errores += 1;
      }
    } catch {
      resumen.errores += 1;
    }
    return;
  }

  let resultado: ResultadoEnvioCorreo;
  try {
    resultado = await adaptador.enviar(mensaje);
  } catch {
    resultado = { ok: false, codigo: "error_red", reintentable: true };
  }

  if (resultado.ok) {
    try {
      const actualizado = await conRecordatorios((db) =>
        marcarRecordatorioEnviado(db, recordatorio.id, ahora),
      );
      if (actualizado) {
        resumen.enviados += 1;
      } else {
        resumen.errores += 1;
      }
    } catch {
      resumen.errores += 1;
    }
    return;
  }

  const reintento = calcularReintento(
    recordatorio.intentos,
    ahora,
    resultado.reintentable,
  );
  if (reintento.estado === "programado") {
    resumen.reintentos += 1;
  } else {
    resumen.fallidos += 1;
  }
  try {
    const actualizado = await conRecordatorios((db) =>
      marcarRecordatorioFallido(
        db,
        recordatorio.id,
        resultado.codigo,
        reintento.proximoIntento,
      ),
    );
    if (!actualizado) {
      resumen.errores += 1;
    }
  } catch {
    resumen.errores += 1;
  }
}

export async function procesarRecordatoriosPendientes(
  opciones: OpcionesProcesamiento = {},
): Promise<ResumenProcesamiento> {
  const ahora = opciones.ahora ?? new Date();
  const limiteSolicitado = opciones.limite ?? LOTE_RECORDATORIOS_POR_DEFECTO;
  const limite = Math.min(
    Math.max(Math.trunc(limiteSolicitado), 1),
    MAX_LOTE_RECORDATORIOS,
  );
  const adaptador = opciones.adaptador ?? adaptadorCorreoPorDefecto();
  const adaptadorWhatsapp =
    opciones.adaptadorWhatsapp ?? adaptadorWhatsappPorDefecto();

  const resumen: ResumenProcesamiento = {
    reclamados: 0,
    enviados: 0,
    reintentos: 0,
    fallidos: 0,
    omitidos: 0,
    respaldos: 0,
    errores: 0,
  };

  const reclamados = await conRecordatorios((db) =>
    reclamarRecordatorios(db, ahora, limite),
  );
  resumen.reclamados = reclamados.length;

  for (const recordatorio of reclamados) {
    if (recordatorio.canal === "whatsapp") {
      await procesarRecordatorioWhatsapp(
        recordatorio,
        ahora,
        adaptadorWhatsapp,
        resumen,
      );
    } else {
      await procesarRecordatorioCorreo(recordatorio, ahora, adaptador, resumen);
    }
  }

  return resumen;
}
