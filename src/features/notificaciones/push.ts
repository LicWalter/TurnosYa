import { sql } from "drizzle-orm";
import { z } from "zod";
import { calcularReintento } from "@/features/recordatorios/procesar";
import { conRecordatorios } from "@/lib/db/tenant";
import { formatearFechaHoraBogota } from "@/lib/fechas";
import {
  crearAdaptadorPush,
  type AdaptadorPush,
  type MensajePush,
} from "@/lib/push";

/** Cola de push al dueño. La procesa el cron de recordatorios. */

const esquemaEnvio = z.object({
  id: z.uuid(),
  tipo: z.enum(["nueva", "cancelada", "reprogramada"]),
  intentos: z.number().int().positive(),
  inicio: z.union([z.date(), z.string()]).transform((valor) => new Date(valor)),
  endpoint: z.string(),
  p256dh: z.string(),
  auth: z.string(),
  servicio_nombre: z.string(),
  profesional_nombre: z.string(),
});

const TITULOS = {
  nueva: "Nueva reserva",
  cancelada: "Cita cancelada",
  reprogramada: "Cita reprogramada",
} as const;

/** Sin datos del cliente: el aviso se ve con la pantalla bloqueada. */
export function construirMensajePush(
  envio: Pick<
    z.infer<typeof esquemaEnvio>,
    "id" | "tipo" | "inicio" | "servicio_nombre" | "profesional_nombre"
  >,
): MensajePush {
  return {
    etiqueta: envio.id,
    titulo: TITULOS[envio.tipo],
    cuerpo: `${envio.servicio_nombre} con ${envio.profesional_nombre} · ${formatearFechaHoraBogota(envio.inicio)}`,
  };
}

export interface ResumenPush {
  reclamadas: number;
  enviadas: number;
  reintentos: number;
  fallidas: number;
  caducadas: number;
  errores: number;
}

async function finalizar(
  id: string,
  estado: "programado" | "enviado" | "fallido" | "caducado",
  error: string | null = null,
  proximo: Date | null = null,
): Promise<void> {
  await conRecordatorios((db) =>
    db.execute(sql`select public.finalizar_push(
      ${id}::uuid, ${estado}::text, ${error}::text,
      ${proximo?.toISOString() ?? null}::timestamptz
    )`),
  );
}

export async function procesarPush(
  opciones: { ahora?: Date; limite?: number; adaptador?: AdaptadorPush } = {},
): Promise<ResumenPush> {
  const ahora = opciones.ahora ?? new Date();
  const adaptador = opciones.adaptador ?? crearAdaptadorPush();
  const filas = await conRecordatorios((db) =>
    db.execute(
      sql`select * from public.reclamar_push(
        ${ahora.toISOString()}::timestamptz, ${opciones.limite ?? 20}::integer
      )`,
    ),
  );
  const envios = Array.from(filas as unknown as readonly unknown[], (fila) =>
    esquemaEnvio.parse(fila),
  );
  const resumen: ResumenPush = {
    reclamadas: envios.length,
    enviadas: 0,
    reintentos: 0,
    fallidas: 0,
    caducadas: 0,
    errores: 0,
  };

  await Promise.all(
    envios.map(async (envio) => {
      try {
        const resultado = await adaptador.enviar(
          envio,
          construirMensajePush(envio),
        );
        if (resultado.ok) {
          await finalizar(envio.id, "enviado");
          resumen.enviadas += 1;
        } else if (resultado.caducada) {
          await finalizar(envio.id, "caducado");
          resumen.caducadas += 1;
        } else {
          const { estado, proximoIntento } = calcularReintento(
            envio.intentos,
            ahora,
            resultado.reintentable,
          );
          await finalizar(envio.id, estado, resultado.codigo, proximoIntento);
          resumen[estado === "programado" ? "reintentos" : "fallidas"] += 1;
        }
      } catch {
        resumen.errores += 1;
      }
    }),
  );
  return resumen;
}
