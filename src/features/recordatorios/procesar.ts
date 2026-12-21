import { sql } from "drizzle-orm";
import type { BaseDatos } from "@/lib/db";
import { conRecordatorios } from "@/lib/db/tenant";
import {
  adaptadorCorreoPorDefecto,
  type AdaptadorCorreo,
  type ResultadoEnvioCorreo,
} from "@/lib/email";
import { construirMensajeCorreoRecordatorio } from "./canales";
import {
  esquemaRecordatorioReclamado,
  LOTE_RECORDATORIOS_POR_DEFECTO,
  MAX_LOTE_RECORDATORIOS,
  type RecordatorioReclamado,
} from "./schemas";

/**
 * Procesamiento de la cola de recordatorios por correo.
 *
 * Política de reintentos: hasta 4 intentos en total. Si un envío falla de
 * forma reintentable, vuelve a `programado` con espera de 5, 15 y 60 minutos
 * según el intento fallido. Un fallo no reintentable o el cuarto intento deja
 * la fila en `fallido` sin `proximo_intento`. Los fallos de una fila nunca
 * interrumpen el resto del lote.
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

export interface OpcionesProcesamiento {
  ahora?: Date;
  limite?: number;
  adaptador?: AdaptadorCorreo;
}

export interface ResumenProcesamiento {
  reclamados: number;
  enviados: number;
  reintentos: number;
  fallidos: number;
  omitidos: number;
  errores: number;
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

  const resumen: ResumenProcesamiento = {
    reclamados: 0,
    enviados: 0,
    reintentos: 0,
    fallidos: 0,
    omitidos: 0,
    errores: 0,
  };

  const reclamados = await conRecordatorios((db) =>
    reclamarRecordatorios(db, ahora, limite),
  );
  resumen.reclamados = reclamados.length;

  for (const recordatorio of reclamados) {
    const mensaje = construirMensajeCorreoRecordatorio(recordatorio);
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
      continue;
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
      continue;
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

  return resumen;
}
