import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema";

export type BaseDatos = PostgresJsDatabase<typeof schema>;

let clienteRuntime: Sql | undefined;

/**
 * Conexión de runtime con el rol restringido `app_runtime`.
 *
 * Se crea de forma perezosa para que el build no necesite credenciales y se
 * reutiliza en el proceso. `prepare: false` es obligatorio con el pooler
 * compartido en modo transacción; `max: 1` evita pipelining y concurrencia
 * dentro del mismo cliente (las transacciones se ejecutan una tras otra).
 */
export function obtenerSqlRuntime(): Sql {
  if (!clienteRuntime) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error(
        "Falta DATABASE_URL (rol app_runtime) para acceder a la base de datos.",
      );
    }
    clienteRuntime = postgres(url, {
      max: 1,
      prepare: false,
      ssl: "require",
    });
  }
  return clienteRuntime;
}

export function crearDb(cliente: Sql): BaseDatos {
  return drizzle(cliente, { schema });
}

export function obtenerDbRuntime(): BaseDatos {
  return crearDb(obtenerSqlRuntime());
}
