import { registrarFallo } from "@/lib/observabilidad/servidor";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Plan } from "@/config/planes";
import { PRECIO_MENSUAL_COP } from "@/config/precios";
import type { BaseDatos } from "@/lib/db";
import { conPagos } from "@/lib/db/tenant";
import {
  crearAdaptadorPagos,
  obtenerConfigPagos,
  type AdaptadorPagos,
  type TransaccionPago,
} from "@/lib/pagos";

/** Cobro de suscripciones. Toda escritura pasa por las RPC de `pagos_worker`. */

export type PlanPago = Exclude<Plan, "gratis">;
export const esquemaPlanPago = z.enum(["basico", "pro"]);

const MONTO_BASICO = PRECIO_MENSUAL_COP.basico * 100;
const MONTO_PRO = PRECIO_MENSUAL_COP.pro * 100;

const esquemaCobro = z.object({
  referencia: z.string(),
  monto: z.number().int().positive(),
  fuente: z.string(),
  transaccion: z.string().nullable(),
  correo: z.string().nullable(),
});
type Cobro = z.infer<typeof esquemaCobro>;

export type ResultadoCobro = "aprobado" | "rechazado" | "pendiente";

async function escalar(
  db: BaseDatos,
  consulta: ReturnType<typeof sql>,
): Promise<unknown> {
  const filas = await db.execute(sql`select ${consulta} as valor`);
  return Array.from(filas as unknown as readonly { valor: unknown }[])[0]
    ?.valor;
}

export function iniciarPrueba(
  negocioId: string,
  plan: PlanPago,
  ahora: Date,
): Promise<unknown> {
  return conPagos((db) =>
    escalar(
      db,
      sql`public.iniciar_prueba_plan(${negocioId}::uuid, ${plan}::text, ${ahora.toISOString()}::timestamptz)`,
    ),
  );
}

export function cancelarRenovacion(negocioId: string): Promise<unknown> {
  return conPagos((db) =>
    escalar(db, sql`public.cancelar_suscripcion(${negocioId}::uuid)`),
  );
}

async function resolver(
  transaccion: TransaccionPago,
  ahora: Date,
): Promise<ResultadoCobro> {
  const { id, referencia, estado, montoCentavos } = transaccion;
  if (estado === "pendiente") {
    return "pendiente";
  }
  const resultado = await conPagos((db) =>
    escalar(
      db,
      sql`public.resolver_cobro(${referencia}::text, ${id}::text, ${estado}::text, ${montoCentavos}::bigint, ${ahora.toISOString()}::timestamptz)`,
    ),
  );
  if (resultado !== "ok" && resultado !== "repetido") {
    return "pendiente";
  }
  return estado === "aprobado" ? "aprobado" : "rechazado";
}

/**
 * Envía un cobro abierto o consulta el que ya tiene transacción. Si no se sabe
 * si Wompi lo recibió queda pendiente y se reintenta con la misma referencia.
 */
async function ejecutarCobro(
  cobro: Cobro,
  adaptador: AdaptadorPagos,
  ahora: Date,
): Promise<ResultadoCobro> {
  if (cobro.transaccion) {
    const transaccion = await adaptador.consultar(cobro.transaccion);
    return transaccion && transaccion.referencia === cobro.referencia
      ? resolver(transaccion, ahora)
      : "pendiente";
  }
  // Sin correo: la suscripción se canceló antes de enviar el cobro.
  const respuesta = cobro.correo
    ? await adaptador.cobrar({
        referencia: cobro.referencia,
        montoCentavos: cobro.monto,
        correo: cobro.correo,
        fuente: cobro.fuente,
      })
    : { ok: false as const, codigo: "cancelado", seguro: true };
  if (respuesta.ok) {
    const { transaccion } = respuesta;
    if (transaccion.referencia !== cobro.referencia) {
      return "pendiente";
    }
    await conPagos((db) =>
      escalar(
        db,
        sql`public.registrar_transaccion_cobro(${cobro.referencia}::text, ${transaccion.id}::text)`,
      ),
    );
    return resolver(transaccion, ahora);
  }
  if (!respuesta.seguro) {
    return "pendiente";
  }
  await conPagos((db) =>
    escalar(
      db,
      sql`public.resolver_cobro(${cobro.referencia}::text, null, 'error', null, ${ahora.toISOString()}::timestamptz)`,
    ),
  );
  return "rechazado";
}

export type ResultadoSuscripcion =
  ResultadoCobro | "programado" | "tarjeta_rechazada" | "error";

/** Guarda la tarjeta tokenizada y cobra si no hay un periodo vigente. */
export async function suscribir(
  datos: {
    negocioId: string;
    correo: string;
    plan: PlanPago;
    token: string;
    aceptaTerminos: string;
    aceptaDatos: string;
  },
  adaptador: AdaptadorPagos,
  ahora: Date = new Date(),
): Promise<ResultadoSuscripcion> {
  const { negocioId, correo, plan } = datos;
  const fuente = await adaptador.crearFuente(datos);
  if (!fuente.ok) {
    return "tarjeta_rechazada";
  }
  const cobro = await conPagos(async (db) => {
    const paso = await escalar(
      db,
      sql`public.guardar_fuente_pago(${negocioId}::uuid, ${plan}::text, ${fuente.id}::text, ${correo}::text, ${ahora.toISOString()}::timestamptz)`,
    );
    if (paso !== "cobrar") {
      return paso === "programado" ? "programado" : "error";
    }
    const abierto = await escalar(
      db,
      sql`public.abrir_cobro_suscripcion(${negocioId}::uuid, ${MONTO_BASICO}::bigint, ${MONTO_PRO}::bigint, ${ahora.toISOString()}::timestamptz)`,
    );
    // Ya hay un cobro en curso: no se abre otro.
    return abierto ? esquemaCobro.parse(abierto) : "pendiente";
  });
  return typeof cobro === "string"
    ? cobro
    : ejecutarCobro(cobro, adaptador, ahora);
}

export interface ResumenCobros {
  aprobados: number;
  rechazados: number;
  pendientes: number;
  errores: number;
}

/** Vencimientos, renovaciones y cobros sin respuesta. Lo llama el cron. */
export async function procesarCobros(
  ahora: Date = new Date(),
  adaptador?: AdaptadorPagos,
): Promise<ResumenCobros | null> {
  const config = obtenerConfigPagos();
  const pagos = adaptador ?? (config ? crearAdaptadorPagos(config) : null);
  if (!pagos) {
    return null;
  }
  const cobros = z
    .array(esquemaCobro)
    .parse(
      await conPagos((db) =>
        escalar(
          db,
          sql`public.reclamar_cobros(${MONTO_BASICO}::bigint, ${MONTO_PRO}::bigint, ${ahora.toISOString()}::timestamptz)`,
        ),
      ),
    );
  const resumen = { aprobados: 0, rechazados: 0, pendientes: 0, errores: 0 };
  for (const cobro of cobros) {
    try {
      const resultado = await ejecutarCobro(cobro, pagos, ahora);
      if (resultado === "aprobado") resumen.aprobados += 1;
      else if (resultado === "rechazado") resumen.rechazados += 1;
      else resumen.pendientes += 1;
    } catch (error) {
      registrarFallo("cobro", error);
      resumen.errores += 1;
    }
  }
  return resumen;
}

/** Registra el evento y aplica el estado que Wompi confirmó por consulta. */
export async function registrarEventoPago(
  tipo: string,
  { id, referencia, estado, montoCentavos }: TransaccionPago,
  ahora: Date = new Date(),
): Promise<string> {
  return String(
    await conPagos((db) =>
      escalar(
        db,
        sql`public.procesar_evento_pago(${`${id}:${estado}`}::text, ${tipo}::text, ${referencia}::text, ${id}::text, ${estado}::text, ${montoCentavos}::bigint, ${ahora.toISOString()}::timestamptz)`,
      ),
    ),
  );
}
