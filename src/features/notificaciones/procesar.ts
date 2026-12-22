import { sql } from "drizzle-orm";
import { z } from "zod";
import { calcularReintento } from "@/features/recordatorios/procesar";
import { esCorreoValido } from "@/features/recordatorios/schemas";
import { conRecordatorios } from "@/lib/db/tenant";
import {
  adaptadorCorreoPorDefecto,
  type AdaptadorCorreo,
  type CorreoSalida,
  type ResultadoEnvioCorreo,
} from "@/lib/email";
import { formatearFechaHoraBogota } from "@/lib/fechas";

/** Correos al dueño cuando un cliente cancela o reprograma su cita. */

const fechaBd = z
  .union([z.date(), z.string()])
  .transform((valor) => (valor instanceof Date ? valor : new Date(valor)));

const esquemaNotificacion = z.object({
  id: z.uuid(),
  tipo: z.enum(["cancelada", "reprogramada"]),
  intentos: z.number().int().positive(),
  inicio: fechaBd,
  inicio_anterior: fechaBd.nullable(),
  negocio_nombre: z.string(),
  dueno_correo: z.string().nullable(),
  cliente_nombre: z.string(),
  servicio_nombre: z.string(),
  profesional_nombre: z.string(),
});

export type NotificacionReclamada = z.infer<typeof esquemaNotificacion>;

export function construirCorreoDueno(
  aviso: NotificacionReclamada,
): CorreoSalida | null {
  if (!esCorreoValido(aviso.dueno_correo)) {
    return null;
  }
  const accion = aviso.tipo === "cancelada" ? "canceló" : "cambió la hora de";
  return {
    para: aviso.dueno_correo!.trim().toLowerCase(),
    asunto:
      aviso.tipo === "cancelada"
        ? `Cita cancelada en ${aviso.negocio_nombre}`
        : `Cita reprogramada en ${aviso.negocio_nombre}`,
    texto: [
      `${aviso.cliente_nombre} ${accion} su cita.`,
      "",
      `Servicio: ${aviso.servicio_nombre}`,
      `Profesional: ${aviso.profesional_nombre}`,
      ...(aviso.inicio_anterior
        ? [`Antes: ${formatearFechaHoraBogota(aviso.inicio_anterior)}`]
        : []),
      `${aviso.inicio_anterior ? "Ahora" : "Fecha y hora"}: ${formatearFechaHoraBogota(aviso.inicio)} (hora de Colombia)`,
      "",
      aviso.tipo === "cancelada"
        ? "El horario quedó libre para otra reserva."
        : "La agenda ya muestra la nueva hora.",
    ].join("\n"),
  };
}

export interface ResumenNotificaciones {
  reclamadas: number;
  enviadas: number;
  reintentos: number;
  fallidas: number;
  omitidas: number;
  errores: number;
}

async function finalizar(
  id: string,
  estado: "programado" | "enviado" | "fallido" | "omitido",
  error: string | null,
  proximo: Date | null,
): Promise<boolean> {
  const filas = await conRecordatorios((db) =>
    db.execute(sql`select public.finalizar_notificacion_correo(
      ${id}::uuid, ${estado}::text, ${error}::text,
      ${proximo?.toISOString() ?? null}::timestamptz
    ) as ok`),
  );
  return (
    Array.from(filas as unknown as readonly { ok: boolean }[])[0]?.ok === true
  );
}

export async function procesarNotificacionesDueno(
  opciones: { ahora?: Date; limite?: number; adaptador?: AdaptadorCorreo } = {},
): Promise<ResumenNotificaciones> {
  const ahora = opciones.ahora ?? new Date();
  const adaptador = opciones.adaptador ?? adaptadorCorreoPorDefecto();
  const filas = await conRecordatorios((db) =>
    db.execute(
      sql`select * from public.reclamar_notificaciones_correo(
        ${ahora.toISOString()}::timestamptz, ${opciones.limite ?? 20}::integer
      )`,
    ),
  );
  const avisos = Array.from(filas as unknown as readonly unknown[], (fila) =>
    esquemaNotificacion.parse(fila),
  );
  const resumen: ResumenNotificaciones = {
    reclamadas: avisos.length,
    enviadas: 0,
    reintentos: 0,
    fallidas: 0,
    omitidas: 0,
    errores: 0,
  };

  for (const aviso of avisos) {
    try {
      const mensaje = construirCorreoDueno(aviso);
      if (!mensaje) {
        await finalizar(aviso.id, "omitido", "sin_correo", null);
        resumen.omitidas += 1;
        continue;
      }
      let envio: ResultadoEnvioCorreo;
      try {
        envio = await adaptador.enviar(mensaje);
      } catch {
        envio = { ok: false, codigo: "error_red", reintentable: true };
      }
      if (envio.ok) {
        await finalizar(aviso.id, "enviado", null, null);
        resumen.enviadas += 1;
        continue;
      }
      const reintento = calcularReintento(
        aviso.intentos,
        ahora,
        envio.reintentable,
      );
      await finalizar(
        aviso.id,
        reintento.estado,
        envio.codigo,
        reintento.proximoIntento,
      );
      resumen[reintento.estado === "programado" ? "reintentos" : "fallidas"] +=
        1;
    } catch {
      resumen.errores += 1;
    }
  }
  return resumen;
}
