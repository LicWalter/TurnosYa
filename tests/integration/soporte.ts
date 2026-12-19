import { createHash, randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { expect } from "vitest";
import type { BaseDatos } from "@/lib/db";

/** Crea la conexión de migración usada solo para fixtures y limpieza. */
export function conectarMigracion(): Sql {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) {
    throw new Error(
      "Falta MIGRATION_DATABASE_URL. Complétala en .env.local o en el entorno antes de ejecutar npm run test:db.",
    );
  }
  return postgres(url, { max: 1, ssl: "require" });
}

/** Extrae el SQLSTATE siguiendo la cadena de `cause` (Drizzle envuelve el error). */
export function codigoSql(error: unknown): string | undefined {
  let actual: unknown = error;
  for (let nivel = 0; nivel < 5 && actual; nivel += 1) {
    const code = (actual as { code?: unknown }).code;
    if (typeof code === "string") {
      return code;
    }
    actual = (actual as { cause?: unknown }).cause;
  }
  return undefined;
}

export async function esperarCodigoError(
  promesa: Promise<unknown>,
  codigo: string,
): Promise<void> {
  let capturado: unknown;
  try {
    await promesa;
  } catch (error) {
    capturado = error;
  }
  expect(
    capturado,
    `Se esperaba un error SQLSTATE ${codigo} y la operación no falló.`,
  ).toBeDefined();
  expect(codigoSql(capturado)).toBe(codigo);
}

export async function consultar<T extends Record<string, unknown>>(
  db: BaseDatos,
  query: SQL,
): Promise<T[]> {
  const resultado = await db.execute<T>(query);
  return Array.from(resultado as unknown as readonly T[], (fila) => ({
    ...fila,
  }));
}

export async function filasMigracion<T extends Record<string, unknown>>(
  query: PromiseLike<ArrayLike<unknown>>,
): Promise<T[]> {
  const resultado = await query;
  return Array.from(resultado, (fila) => ({ ...(fila as T) }));
}

export async function crearUsuarioAuth(
  sql: Sql,
  id: string,
  email: string,
): Promise<void> {
  await sql`
    insert into auth.users (
      id, aud, role, email, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    )
    values (
      ${id}::uuid, 'authenticated', 'authenticated', ${email}, now(),
      '{}'::jsonb, '{}'::jsonb, now(), now()
    )
  `;
}

/** Teléfono móvil colombiano único y válido en E.164 (`+57` + 10 dígitos). */
export function telefonoColombiano(): string {
  const digitos = randomUUID()
    .replaceAll("-", "")
    .replace(/\D/g, "")
    .padEnd(9, "0")
    .slice(0, 9);
  return `+573${digitos}`;
}

/** Hash SHA-256 en hexadecimal minúscula de 64 caracteres (formato de token). */
export function hashToken(): string {
  return createHash("sha256").update(randomUUID()).digest("hex");
}
