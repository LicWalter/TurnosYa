import { drizzle } from "drizzle-orm/postgres-js";
import type { Sql, TransactionSql } from "postgres";
import { obtenerSqlRuntime, type BaseDatos } from "./index";
import * as schema from "./schema";

type Consulta<T> = (db: BaseDatos) => Promise<T>;

/**
 * Dentro de `sql.begin()` el `tx` de postgres.js solo expone los métodos de
 * consulta; Drizzle los usa directamente. El tipado de postgres.js separa
 * `TransactionSql` de `Sql`, por eso se ajusta el tipo sin usar `any`.
 *
 * postgres.js 4.3.0 no copia `options` (parsers/serializers) al objeto de la
 * transacción, y Drizzle lo necesita al construir su sesión. Se reutiliza el
 * mismo objeto `options` del cliente raíz, que es donde Drizzle registra sus
 * parsers transparentes.
 */
function dbDeTransaccion(tx: TransactionSql, sql: Sql): BaseDatos {
  const cliente = Object.assign(tx, { options: sql.options });
  return drizzle(cliente as unknown as Sql, { schema });
}

/**
 * Ejecuta `consulta` dentro de una transacción como el rol `authenticated`,
 * con `request.jwt.claims` fijado a `{ sub: userId }` solo para esa transacción.
 *
 * Los claims se pasan como parámetro de `set_config` (nunca concatenados) y el
 * rol se cambia con `SET LOCAL ROLE`, por lo que al terminar la transacción la
 * conexión vuelve a `app_runtime` sin claims ni privilegios de tabla.
 */
export async function conUsuario<T>(
  userId: string,
  consulta: Consulta<T>,
): Promise<T> {
  if (!userId) {
    throw new Error("conUsuario requiere un identificador de usuario.");
  }
  const sql = obtenerSqlRuntime();
  return sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId })}, true)`;
    await tx.unsafe("set local role authenticated");
    return consulta(dbDeTransaccion(tx, sql));
  });
}

/**
 * Ejecuta `consulta` dentro de una transacción como el rol `anon`, sin usuario.
 * `anon` no tiene privilegios sobre tablas; solo podrá ejecutar funciones
 * públicas concretas que se le concedan en fases posteriores.
 */
export async function conAnonimo<T>(consulta: Consulta<T>): Promise<T> {
  const sql = obtenerSqlRuntime();
  return sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ role: "anon" })}, true)`;
    await tx.unsafe("set local role anon");
    return consulta(dbDeTransaccion(tx, sql));
  });
}

/**
 * Ejecuta `consulta` dentro de una transacción como el rol interno
 * `recordatorios_worker`, sin claims de usuario. Ese rol no tiene login ni
 * privilegios sobre tablas: solo puede ejecutar las funciones acotadas de la
 * cola de recordatorios (reclamar y finalizar). Se usa únicamente desde la
 * ruta del cron protegida por `CRON_SECRET`.
 */
export async function conRecordatorios<T>(consulta: Consulta<T>): Promise<T> {
  const sql = obtenerSqlRuntime();
  return sql.begin(async (tx) => {
    await tx.unsafe("set local role recordatorios_worker");
    return consulta(dbDeTransaccion(tx, sql));
  });
}

/**
 * Ejecuta `consulta` dentro de una transacción como el rol interno
 * `webhooks_worker`, sin claims de usuario. Ese rol no tiene login ni
 * privilegios sobre tablas: solo puede ejecutar las funciones acotadas de
 * procesamiento de webhooks. Se usa únicamente desde la ruta del webhook
 * después de verificar la firma del proveedor.
 */
export async function conWebhooks<T>(consulta: Consulta<T>): Promise<T> {
  const sql = obtenerSqlRuntime();
  return sql.begin(async (tx) => {
    await tx.unsafe("set local role webhooks_worker");
    return consulta(dbDeTransaccion(tx, sql));
  });
}

/**
 * Ejecuta `consulta` como el rol interno `pagos_worker`, sin claims ni
 * privilegios sobre tablas: solo puede ejecutar las funciones de cobro. El
 * negocio debe venir de la sesión ya verificada, nunca del cliente.
 */
export async function conPagos<T>(consulta: Consulta<T>): Promise<T> {
  const sql = obtenerSqlRuntime();
  return sql.begin(async (tx) => {
    await tx.unsafe("set local role pagos_worker");
    return consulta(dbDeTransaccion(tx, sql));
  });
}
