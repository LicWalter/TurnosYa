import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { obtenerSqlRuntime, type BaseDatos } from "@/lib/db";
import { conAnonimo, conUsuario } from "@/lib/db/tenant";

const TABLAS = ["businesses", "members", "subscriptions"] as const;
type Tabla = (typeof TABLAS)[number];

const PRIVILEGIOS_TABLA = [
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "TRUNCATE",
  "REFERENCES",
  "TRIGGER",
] as const;
type PrivilegioTabla = (typeof PRIVILEGIOS_TABLA)[number];

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

const ids = {
  usuarios: {
    ownerA: randomUUID(),
    staffA: randomUUID(),
    ownerB: randomUUID(),
    staffB: randomUUID(),
    sinMembresia: randomUUID(),
  },
  negocios: {
    a: randomUUID(),
    b: randomUUID(),
  },
  miembros: {
    ownerA: randomUUID(),
    staffA: randomUUID(),
    ownerB: randomUUID(),
    staffB: randomUUID(),
  },
  suscripciones: {
    a: randomUUID(),
    b: randomUUID(),
  },
};

const datos = {
  negocioA: `Negocio A ${runId}`,
  negocioB: `Negocio B ${runId}`,
  slugA: `prueba-a-${runId}`,
  slugB: `prueba-b-${runId}`,
  staffANombre: `Staff A ${runId}`,
  miembroTemporalNombre: `Temporal ${runId}`,
};

let sqlMigracion: Sql | undefined;
let esquemaDisponible = false;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
}

async function consultar<T extends Record<string, unknown>>(
  db: BaseDatos,
  query: SQL,
): Promise<T[]> {
  const resultado = await db.execute<T>(query);
  return Array.from(resultado as unknown as readonly T[], (fila) => ({
    ...fila,
  }));
}

async function filasMigracion<T extends Record<string, unknown>>(
  query: PromiseLike<ArrayLike<unknown>>,
): Promise<T[]> {
  const resultado = await query;
  return Array.from(resultado, (fila) => ({ ...(fila as T) }));
}

/** Extrae el SQLSTATE siguiendo la cadena de `cause` (Drizzle envuelve el error). */
function codigoSql(error: unknown): string | undefined {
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

async function esperarCodigoError(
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

function mapaPrivilegios(
  permitidos: readonly PrivilegioTabla[],
): Record<PrivilegioTabla, boolean> {
  return Object.fromEntries(
    PRIVILEGIOS_TABLA.map((privilegio) => [
      privilegio,
      permitidos.includes(privilegio),
    ]),
  ) as Record<PrivilegioTabla, boolean>;
}

async function privilegiosDe(
  rol: string,
  tabla: Tabla,
): Promise<Record<PrivilegioTabla, boolean>> {
  const resultado = mapaPrivilegios([]);
  for (const privilegio of PRIVILEGIOS_TABLA) {
    const fila = await sqlMig()<{ permitido: boolean }[]>`
      select has_table_privilege(
        ${rol}::name,
        ${`public.${tabla}`}::text,
        ${privilegio}::text
      ) as permitido
    `;
    resultado[privilegio] = fila[0].permitido;
  }
  return resultado;
}

beforeAll(async () => {
  const runtimeUrl = process.env.DATABASE_URL;
  const migracionUrl = process.env.MIGRATION_DATABASE_URL;
  if (!runtimeUrl || !migracionUrl) {
    throw new Error(
      "Faltan DATABASE_URL y/o MIGRATION_DATABASE_URL. Complétalas en .env.local o en el entorno antes de ejecutar npm run test:db.",
    );
  }

  sqlMigracion = postgres(migracionUrl, { max: 1, ssl: "require" });

  const [tablas] = await sqlMig()<
    {
      businesses: string | null;
      members: string | null;
      subscriptions: string | null;
    }[]
  >`
    select
      to_regclass('public.businesses')::text as businesses,
      to_regclass('public.members')::text as members,
      to_regclass('public.subscriptions')::text as subscriptions
  `;
  if (!tablas.businesses || !tablas.members || !tablas.subscriptions) {
    throw new Error(
      "Faltan las tablas de la Fase 2. Ejecuta npm run db:migrate antes de npm run test:db.",
    );
  }
  esquemaDisponible = true;

  // La conexión de runtime debe autenticarse realmente como app_runtime.
  const sqlRuntime = obtenerSqlRuntime();
  const [sesionRuntime] = await sqlRuntime<
    { usuario: string; sesion: string }[]
  >`
    select current_user::text as usuario, session_user::text as sesion
  `;
  expect(sesionRuntime.usuario).toBe("app_runtime");
  expect(sesionRuntime.sesion).toBe("app_runtime");

  for (const [nombre, id] of Object.entries(ids.usuarios)) {
    const email = `tenant-${nombre.toLowerCase()}-${runId}@ejemplo.test`;
    await sqlMig()`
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

  await sqlMig()`
    insert into public.businesses (id, nombre, slug)
    values
      (${ids.negocios.a}::uuid, ${datos.negocioA}, ${datos.slugA}),
      (${ids.negocios.b}::uuid, ${datos.negocioB}, ${datos.slugB})
  `;

  await sqlMig()`
    insert into public.subscriptions (id, business_id, plan, estado)
    values
      (${ids.suscripciones.a}::uuid, ${ids.negocios.a}::uuid, 'gratis', 'prueba'),
      (${ids.suscripciones.b}::uuid, ${ids.negocios.b}::uuid, 'basico', 'activa')
  `;

  await sqlMig()`
    insert into public.members (id, business_id, user_id, rol, nombre)
    values
      (${ids.miembros.ownerA}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.ownerA}::uuid, 'owner', ${`Dueña A ${runId}`}),
      (${ids.miembros.staffA}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.staffA}::uuid, 'staff', ${datos.staffANombre}),
      (${ids.miembros.ownerB}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.ownerB}::uuid, 'owner', ${`Dueño B ${runId}`}),
      (${ids.miembros.staffB}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.staffB}::uuid, 'staff', ${`Staff B ${runId}`})
  `;
});

afterAll(async () => {
  if (!sqlMigracion) {
    return;
  }
  try {
    if (esquemaDisponible) {
      await sqlMig()`
        delete from public.subscriptions
        where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
      `;
      await sqlMig()`
        delete from public.members
        where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
      `;
      await sqlMig()`
        delete from public.businesses
        where id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
      `;
      await sqlMig()`
        delete from auth.users
        where id in (
          ${ids.usuarios.ownerA}::uuid,
          ${ids.usuarios.staffA}::uuid,
          ${ids.usuarios.ownerB}::uuid,
          ${ids.usuarios.staffB}::uuid,
          ${ids.usuarios.sinMembresia}::uuid
        )
      `;
    }
  } finally {
    await sqlMigracion.end();
    sqlMigracion = undefined;
  }
});

describe("esquema, roles y privilegios", () => {
  it("registra todas las migraciones de Drizzle y tiene el esquema esperado", async () => {
    const journal = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL(
            "../../supabase/migrations/meta/_journal.json",
            import.meta.url,
          ),
        ),
        "utf8",
      ),
    ) as { entries: unknown[] };

    const [migraciones] = await sqlMig()<{ total: number }[]>`
      select count(*)::int as total from drizzle.__drizzle_migrations
    `;
    expect(migraciones.total).toBe(journal.entries.length);
    expect(migraciones.total).toBeGreaterThanOrEqual(5);

    const rls = await filasMigracion<{
      relname: string;
      relrowsecurity: boolean;
    }>(
      sqlMig()`
      select c.relname, c.relrowsecurity
      from pg_catalog.pg_class c
      where c.relnamespace = 'public'::regnamespace
        and c.relname in ('businesses', 'members', 'subscriptions')
      order by c.relname
    `,
    );
    expect(rls).toEqual([
      { relname: "businesses", relrowsecurity: true },
      { relname: "members", relrowsecurity: true },
      { relname: "subscriptions", relrowsecurity: true },
    ]);

    const politicas = await filasMigracion<{
      tablename: string;
      policyname: string;
      cmd: string;
      roles: string[];
    }>(
      sqlMig()`
      select tablename, policyname, cmd, roles::text[] as roles
      from pg_catalog.pg_policies
      where schemaname = 'public'
        and tablename in ('businesses', 'members', 'subscriptions')
      order by tablename, policyname
    `,
    );
    expect(politicas.map((p) => `${p.tablename}.${p.policyname}`)).toEqual([
      "businesses.businesses_select_members",
      "businesses.businesses_update_owner",
      "members.members_delete_owner_pending",
      "members.members_insert_owner",
      "members.members_select_owner_or_self",
      "members.members_update_owner",
      "subscriptions.subscriptions_select_owner",
    ]);
    for (const politica of politicas) {
      expect(politica.roles).toEqual(["authenticated"]);
    }
    expect(
      Object.fromEntries(politicas.map((p) => [p.policyname, p.cmd])),
    ).toEqual({
      businesses_select_members: "SELECT",
      businesses_update_owner: "UPDATE",
      members_delete_owner_pending: "DELETE",
      members_insert_owner: "INSERT",
      members_select_owner_or_self: "SELECT",
      members_update_owner: "UPDATE",
      subscriptions_select_owner: "SELECT",
    });

    const restricciones = await filasMigracion<{ conname: string }>(
      sqlMig()`
      select conname
      from pg_catalog.pg_constraint
      where conrelid in (
        'public.businesses'::regclass,
        'public.members'::regclass,
        'public.subscriptions'::regclass
      )
    `,
    );
    expect(restricciones.map((r) => r.conname)).toEqual(
      expect.arrayContaining([
        "businesses_slug_unique",
        "businesses_slug_formato_check",
        "businesses_moneda_formato_check",
        "members_rol_check",
        "members_estado_invitacion_check",
        "members_invitacion_pendiente_check",
        "members_correo_formato_check",
        "members_id_business_id_unique",
        "members_business_id_businesses_id_fk",
        "members_user_id_auth_users_fk",
        "subscriptions_business_id_unique",
        "subscriptions_plan_check",
        "subscriptions_estado_check",
        "subscriptions_business_id_businesses_id_fk",
      ]),
    );

    const indices = await filasMigracion<{
      indexname: string;
      indexdef: string;
    }>(
      sqlMig()`
      select indexname, indexdef
      from pg_catalog.pg_indexes
      where schemaname = 'public'
        and tablename in ('businesses', 'members', 'subscriptions')
    `,
    );
    expect(indices.map((i) => i.indexname)).toEqual(
      expect.arrayContaining([
        "businesses_slug_unique",
        "members_id_business_id_unique",
        "members_business_id_user_id_unique",
        "members_business_id_correo_unique",
        "members_business_id_idx",
        "members_user_id_idx",
        "subscriptions_business_id_unique",
      ]),
    );
    const indiceParcial = indices.find(
      (i) => i.indexname === "members_business_id_user_id_unique",
    );
    expect(indiceParcial?.indexdef).toMatch(/where/i);
    expect(indiceParcial?.indexdef).toMatch(/is not null/i);
    const indiceCorreo = indices.find(
      (i) => i.indexname === "members_business_id_correo_unique",
    );
    expect(indiceCorreo?.indexdef).toMatch(/unique/i);
    expect(indiceCorreo?.indexdef).toMatch(/where/i);
    expect(indiceCorreo?.indexdef).toMatch(/is not null/i);

    const triggers = await filasMigracion<{ relname: string; tgname: string }>(
      sqlMig()`
      select c.relname, t.tgname
      from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      where not t.tgisinternal
        and c.relnamespace = 'public'::regnamespace
        and c.relname in ('businesses', 'members', 'subscriptions')
      order by c.relname
    `,
    );
    expect(triggers).toEqual([
      { relname: "businesses", tgname: "businesses_actualizado_en" },
      { relname: "members", tgname: "members_actualizado_en" },
      { relname: "subscriptions", tgname: "subscriptions_actualizado_en" },
    ]);

    const funciones = await filasMigracion<{
      proname: string;
      prosecdef: boolean;
      proconfig: string[] | null;
    }>(
      sqlMig()`
      select p.proname, p.prosecdef, p.proconfig
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private'
        and p.proname in ('user_business_ids', 'is_business_owner', 'actualizado_en')
      order by p.proname
    `,
    );
    const porNombreFuncion = Object.fromEntries(
      funciones.map((f) => [f.proname, f]),
    );
    expect(porNombreFuncion.user_business_ids?.prosecdef).toBe(true);
    expect(porNombreFuncion.is_business_owner?.prosecdef).toBe(true);
    expect(porNombreFuncion.actualizado_en?.prosecdef).toBe(false);
    for (const funcion of funciones) {
      expect(funcion.proconfig ?? []).toEqual(
        expect.arrayContaining([expect.stringMatching(/^search_path=/)]),
      );
    }

    const [privilegiosFunciones] = await sqlMig()<
      {
        auth_business_ids: boolean;
        auth_owner: boolean;
        anon_business_ids: boolean;
        anon_owner: boolean;
        app_business_ids: boolean;
      }[]
    >`
      select
        has_function_privilege('authenticated', 'private.user_business_ids()', 'EXECUTE') as auth_business_ids,
        has_function_privilege('authenticated', 'private.is_business_owner(uuid)', 'EXECUTE') as auth_owner,
        has_function_privilege('anon', 'private.user_business_ids()', 'EXECUTE') as anon_business_ids,
        has_function_privilege('anon', 'private.is_business_owner(uuid)', 'EXECUTE') as anon_owner,
        has_function_privilege('app_runtime', 'private.user_business_ids()', 'EXECUTE') as app_business_ids
    `;
    expect(privilegiosFunciones).toEqual({
      auth_business_ids: true,
      auth_owner: true,
      anon_business_ids: false,
      anon_owner: false,
      app_business_ids: false,
    });
  });

  it("app_runtime no hereda, no puede hacer bypass de RLS y no tiene privilegios de tabla", async () => {
    const [rol] = await sqlMig()<
      {
        rolsuper: boolean;
        rolinherit: boolean;
        rolcanlogin: boolean;
        rolreplication: boolean;
        rolbypassrls: boolean;
        rolcreaterole: boolean;
        rolcreatedb: boolean;
      }[]
    >`
      select rolsuper, rolinherit, rolcanlogin, rolreplication, rolbypassrls,
             rolcreaterole, rolcreatedb
      from pg_catalog.pg_roles
      where rolname = 'app_runtime'
    `;
    expect(rol).toEqual({
      rolsuper: false,
      rolinherit: false,
      rolcanlogin: true,
      rolreplication: false,
      rolbypassrls: false,
      rolcreaterole: false,
      rolcreatedb: false,
    });

    const membresias = await filasMigracion<{
      rol: string;
      admin_option: boolean;
      inherit_option: boolean;
      set_option: boolean;
    }>(
      sqlMig()`
      select r.rolname as rol, am.admin_option, am.inherit_option, am.set_option
      from pg_catalog.pg_auth_members am
      join pg_catalog.pg_roles r on r.oid = am.roleid
      join pg_catalog.pg_roles m on m.oid = am.member
      where m.rolname = 'app_runtime'
        and r.rolname in ('authenticated', 'anon')
      order by r.rolname
    `,
    );
    expect(membresias).toEqual([
      {
        rol: "anon",
        admin_option: false,
        inherit_option: false,
        set_option: true,
      },
      {
        rol: "authenticated",
        admin_option: false,
        inherit_option: false,
        set_option: true,
      },
    ]);

    const todosFalsos = mapaPrivilegios([]);
    const esperadoAuthenticated: Record<
      Tabla,
      Record<PrivilegioTabla, boolean>
    > = {
      businesses: mapaPrivilegios(["SELECT", "UPDATE"]),
      members: mapaPrivilegios(["SELECT", "INSERT", "UPDATE", "DELETE"]),
      subscriptions: mapaPrivilegios(["SELECT"]),
    };

    for (const tabla of TABLAS) {
      expect(await privilegiosDe("authenticated", tabla)).toEqual(
        esperadoAuthenticated[tabla],
      );
      expect(await privilegiosDe("anon", tabla)).toEqual(todosFalsos);
      expect(await privilegiosDe("app_runtime", tabla)).toEqual(todosFalsos);
    }
  });

  it("neutraliza los privilegios por defecto de objetos nuevos en public", async () => {
    const nombrePrueba = `public.__probe_default_acl_${runId}`;
    let resultado:
      | { anon: boolean; authenticated: boolean; app_runtime: boolean }
      | undefined;

    await sqlMig().begin(async (tx) => {
      await tx.unsafe(`create table ${nombrePrueba} (id integer)`);
      const [fila] = await tx<
        { anon: boolean; authenticated: boolean; app_runtime: boolean }[]
      >`
        select
          has_table_privilege('anon', ${nombrePrueba}::text, 'SELECT') as anon,
          has_table_privilege('authenticated', ${nombrePrueba}::text, 'SELECT') as authenticated,
          has_table_privilege('app_runtime', ${nombrePrueba}::text, 'SELECT') as app_runtime
      `;
      resultado = fila;
      await tx.unsafe(`drop table ${nombrePrueba}`);
    });

    expect(resultado).toEqual({
      anon: false,
      authenticated: false,
      app_runtime: false,
    });
  });

  it("las restricciones y checks rechazan datos inválidos", async () => {
    await esperarCodigoError(
      sqlMig()`insert into public.businesses (nombre, slug) values ('Inválido', 'Slug Invalido')`,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`insert into public.businesses (nombre, slug, moneda) values ('Inválido', ${`moneda-${runId}`}, 'usd')`,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`insert into public.businesses (nombre, slug) values ('Duplicado', ${datos.slugA})`,
      "23505",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.members (business_id, rol, nombre)
        values (${ids.negocios.a}::uuid, 'admin', 'Rol inválido')
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.members (business_id, user_id, rol, nombre)
        values (${ids.negocios.a}::uuid, ${randomUUID()}::uuid, 'staff', 'Usuario inexistente')
      `,
      "23503",
    );
    await sqlMig()`
      update public.members
      set user_id = null
      where id = ${ids.miembros.staffB}::uuid
    `;
    await esperarCodigoError(
      sqlMig()`
        insert into public.members (business_id, user_id, rol, nombre)
        values (${ids.negocios.a}::uuid, ${ids.usuarios.ownerA}::uuid, 'staff', 'Duplicado')
      `,
      "23505",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.subscriptions (business_id, plan, estado)
        values (${ids.negocios.a}::uuid, 'gratis', 'prueba')
      `,
      "23505",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.subscriptions (business_id, plan, estado)
        values (${ids.negocios.b}::uuid, 'platino', 'activa')
      `,
      "23514",
    );
  });
});

describe("aislamiento y RLS con app_runtime", () => {
  it("conUsuario y conAnonimo fijan rol y claims solo dentro de la transacción", async () => {
    const sesionUsuario = (
      await conUsuario(ids.usuarios.ownerA, (db) =>
        consultar<{
          usuario: string;
          sesion: string;
          uid: string | null;
          claims: string | null;
        }>(
          db,
          sql`
          select
            current_user::text as usuario,
            session_user::text as sesion,
            auth.uid()::text as uid,
            current_setting('request.jwt.claims', true) as claims
        `,
        ),
      )
    )[0];
    expect(sesionUsuario.usuario).toBe("authenticated");
    expect(sesionUsuario.sesion).toBe("app_runtime");
    expect(sesionUsuario.uid).toBe(ids.usuarios.ownerA);
    expect(JSON.parse(sesionUsuario.claims ?? "{}")).toMatchObject({
      sub: ids.usuarios.ownerA,
    });

    const sesionAnonima = (
      await conAnonimo((db) =>
        consultar<{ usuario: string; sesion: string; claims: string | null }>(
          db,
          sql`
            select
              current_user::text as usuario,
              session_user::text as sesion,
              current_setting('request.jwt.claims', true) as claims
          `,
        ),
      )
    )[0];
    expect(sesionAnonima.usuario).toBe("anon");
    expect(sesionAnonima.sesion).toBe("app_runtime");
    expect(JSON.parse(sesionAnonima.claims ?? "{}")).toEqual({ role: "anon" });
  });

  it("A lee su negocio, sus miembros y su suscripción, pero nada de B", async () => {
    const lectura = await conUsuario(ids.usuarios.ownerA, async (db) => {
      const negocios = await consultar<{ id: string }>(
        db,
        sql`select id from public.businesses`,
      );
      const miembros = await consultar<{ id: string; business_id: string }>(
        db,
        sql`select id, business_id from public.members`,
      );
      const suscripciones = await consultar<{
        id: string;
        business_id: string;
      }>(db, sql`select id, business_id from public.subscriptions`);
      const negocioB = await consultar<{ id: string }>(
        db,
        sql`select id from public.businesses where id = ${ids.negocios.b}::uuid`,
      );
      const miembrosB = await consultar<{ id: string }>(
        db,
        sql`select id from public.members where business_id = ${ids.negocios.b}::uuid`,
      );
      const suscripcionB = await consultar<{ id: string }>(
        db,
        sql`select id from public.subscriptions where business_id = ${ids.negocios.b}::uuid`,
      );
      return {
        negocios,
        miembros,
        suscripciones,
        negocioB,
        miembrosB,
        suscripcionB,
      };
    });

    expect(lectura.negocios.map((n) => n.id)).toEqual([ids.negocios.a]);
    expect(lectura.miembros.map((m) => m.id)).toEqual(
      expect.arrayContaining([ids.miembros.ownerA, ids.miembros.staffA]),
    );
    expect(
      lectura.miembros.every((m) => m.business_id === ids.negocios.a),
    ).toBe(true);
    expect(lectura.suscripciones).toEqual([
      { id: ids.suscripciones.a, business_id: ids.negocios.a },
    ]);
    expect(lectura.negocioB).toEqual([]);
    expect(lectura.miembrosB).toEqual([]);
    expect(lectura.suscripcionB).toEqual([]);
  });

  it("A no modifica el negocio ni los miembros de B", async () => {
    const negocioActualizado = await conUsuario(ids.usuarios.ownerA, (db) =>
      consultar<{ id: string }>(
        db,
        sql`
        update public.businesses
        set nombre = 'Nombre hackeado desde A'
        where id = ${ids.negocios.b}::uuid
        returning id
      `,
      ),
    );
    expect(negocioActualizado).toEqual([]);

    const miembroActualizado = await conUsuario(ids.usuarios.ownerA, (db) =>
      consultar<{ id: string }>(
        db,
        sql`
        update public.members
        set nombre = 'Nombre hackeado desde A'
        where id = ${ids.miembros.ownerB}::uuid
        returning id
      `,
      ),
    );
    expect(miembroActualizado).toEqual([]);

    const [negocioB] = await sqlMig()<{ nombre: string }[]>`
      select nombre from public.businesses where id = ${ids.negocios.b}::uuid
    `;
    expect(negocioB.nombre).toBe(datos.negocioB);
    const [miembroB] = await sqlMig()<{ nombre: string }[]>`
      select nombre from public.members where id = ${ids.miembros.ownerB}::uuid
    `;
    expect(miembroB.nombre).toBe(`Dueño B ${runId}`);
  });

  it("A no puede insertar ni mover miembros hacia B (WITH CHECK)", async () => {
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
          insert into public.members (business_id, rol, nombre)
          values (${ids.negocios.b}::uuid, 'staff', 'Intruso desde A')
        `,
        ),
      ),
      "42501",
    );

    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
          update public.members
          set business_id = ${ids.negocios.b}::uuid
          where id = ${ids.miembros.staffA}::uuid
          returning id
        `,
        ),
      ),
      "42501",
    );

    const [intrusos] = await sqlMig()<{ total: number }[]>`
      select count(*)::int as total
      from public.members
      where business_id = ${ids.negocios.b}::uuid
        and nombre = 'Intruso desde A'
    `;
    expect(intrusos.total).toBe(0);
    const [miembroMovido] = await sqlMig()<{ business_id: string }[]>`
      select business_id from public.members where id = ${ids.miembros.staffA}::uuid
    `;
    expect(miembroMovido.business_id).toBe(ids.negocios.a);
  });

  it("un usuario autenticado sin membresía no ve ni modifica nada", async () => {
    const lectura = await conUsuario(ids.usuarios.sinMembresia, async (db) => {
      const negocios = await consultar<{ id: string }>(
        db,
        sql`select id from public.businesses`,
      );
      const miembros = await consultar<{ id: string }>(
        db,
        sql`select id from public.members`,
      );
      const suscripciones = await consultar<{ id: string }>(
        db,
        sql`select id from public.subscriptions`,
      );
      const actualizados = await consultar<{ id: string }>(
        db,
        sql`
        update public.businesses
        set nombre = 'Sin permiso'
        where id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
        returning id
      `,
      );
      const [sesion] = await consultar<{ uid: string | null }>(
        db,
        sql`select auth.uid()::text as uid`,
      );
      return { negocios, miembros, suscripciones, actualizados, sesion };
    });

    expect(lectura.negocios).toEqual([]);
    expect(lectura.miembros).toEqual([]);
    expect(lectura.suscripciones).toEqual([]);
    expect(lectura.actualizados).toEqual([]);
    expect(lectura.sesion.uid).toBe(ids.usuarios.sinMembresia);

    await esperarCodigoError(
      conUsuario(ids.usuarios.sinMembresia, (db) =>
        consultar(
          db,
          sql`
          insert into public.members (business_id, rol, nombre)
          values (${ids.negocios.a}::uuid, 'staff', 'Sin membresía')
        `,
        ),
      ),
      "42501",
    );
  });

  it("staff de A solo ve su fila y no puede leer suscripciones ni escribir", async () => {
    const lectura = await conUsuario(ids.usuarios.staffA, async (db) => {
      const miembros = await consultar<{
        id: string;
        user_id: string | null;
        business_id: string;
      }>(db, sql`select id, user_id, business_id from public.members`);
      const negocios = await consultar<{ id: string }>(
        db,
        sql`select id from public.businesses`,
      );
      const suscripciones = await consultar<{ id: string }>(
        db,
        sql`select id from public.subscriptions`,
      );
      const negocioActualizado = await consultar<{ id: string }>(
        db,
        sql`
        update public.businesses
        set nombre = 'Editado por staff'
        where id = ${ids.negocios.a}::uuid
        returning id
      `,
      );
      const miembroActualizado = await consultar<{ id: string }>(
        db,
        sql`
        update public.members
        set rol = 'owner'
        where id = ${ids.miembros.staffA}::uuid
        returning id
      `,
      );
      return {
        miembros,
        negocios,
        suscripciones,
        negocioActualizado,
        miembroActualizado,
      };
    });

    expect(lectura.miembros).toEqual([
      {
        id: ids.miembros.staffA,
        user_id: ids.usuarios.staffA,
        business_id: ids.negocios.a,
      },
    ]);
    expect(lectura.negocios).toEqual([{ id: ids.negocios.a }]);
    expect(lectura.suscripciones).toEqual([]);
    expect(lectura.negocioActualizado).toEqual([]);
    expect(lectura.miembroActualizado).toEqual([]);

    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        consultar(
          db,
          sql`
          insert into public.members (business_id, rol, nombre)
          values (${ids.negocios.a}::uuid, 'staff', 'Insertado por staff')
        `,
        ),
      ),
      "42501",
    );

    const [negocioA] = await sqlMig()<{ nombre: string }[]>`
      select nombre from public.businesses where id = ${ids.negocios.a}::uuid
    `;
    expect(negocioA.nombre).toBe(datos.negocioA);
    const [staffA] = await sqlMig()<{ rol: string }[]>`
      select rol from public.members where id = ${ids.miembros.staffA}::uuid
    `;
    expect(staffA.rol).toBe("staff");
  });

  it("el owner de A gestiona miembros, actualiza su negocio y no escribe otros recursos", async () => {
    const [negocioAntes] = await sqlMig()<{ actualizado_en: Date | string }[]>`
      select actualizado_en from public.businesses where id = ${ids.negocios.a}::uuid
    `;

    const actualizados = await conUsuario(ids.usuarios.ownerA, (db) =>
      consultar<{ id: string; actualizado_en: Date | string }>(
        db,
        sql`
        update public.businesses
        set nombre = ${`${datos.negocioA} actualizado`}
        where id = ${ids.negocios.a}::uuid
        returning id, actualizado_en
      `,
      ),
    );
    expect(actualizados).toHaveLength(1);
    expect(actualizados[0].id).toBe(ids.negocios.a);
    expect(new Date(actualizados[0].actualizado_en).getTime()).toBeGreaterThan(
      new Date(negocioAntes.actualizado_en).getTime(),
    );

    const creado = await conUsuario(ids.usuarios.ownerA, (db) =>
      consultar<{ id: string; business_id: string }>(
        db,
        sql`
        insert into public.members (business_id, rol, nombre)
        values (${ids.negocios.a}::uuid, 'staff', ${datos.miembroTemporalNombre})
        returning id, business_id
      `,
      ),
    );
    expect(creado).toHaveLength(1);
    expect(creado[0].business_id).toBe(ids.negocios.a);
    const idMiembroTemporal = creado[0].id;

    const editado = await conUsuario(ids.usuarios.ownerA, (db) =>
      consultar<{ id: string; activo: boolean }>(
        db,
        sql`
        update public.members
        set activo = false, nombre = ${`${datos.miembroTemporalNombre} editado`}
        where id = ${idMiembroTemporal}::uuid
        returning id, activo
      `,
      ),
    );
    expect(editado).toEqual([{ id: idMiembroTemporal, activo: false }]);

    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
          insert into public.businesses (nombre, slug)
          values ('Negocio no permitido', ${`no-permitido-${runId}`})
        `,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`delete from public.businesses where id = ${ids.negocios.b}::uuid returning id`,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
          insert into public.subscriptions (business_id, plan, estado)
          values (${ids.negocios.a}::uuid, 'pro', 'activa')
        `,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
          update public.subscriptions
          set plan = 'pro'
          where business_id = ${ids.negocios.a}::uuid
          returning id
        `,
        ),
      ),
      "42501",
    );
  });

  it("anon no tiene privilegios de tabla ni puede leer directamente", async () => {
    for (const tabla of TABLAS) {
      expect(await privilegiosDe("anon", tabla)).toEqual(mapaPrivilegios([]));
      await esperarCodigoError(
        conAnonimo((db) =>
          consultar(db, sql.raw(`select * from public.${tabla} limit 1`)),
        ),
        "42501",
      );
    }
  });

  it("app_runtime no puede leer tablas sin SET ROLE ni escalar a otro rol", async () => {
    const sqlRuntime = obtenerSqlRuntime();
    for (const tabla of TABLAS) {
      await esperarCodigoError(
        sqlRuntime.unsafe(`select * from public.${tabla} limit 1`),
        "42501",
      );
    }
    await esperarCodigoError(
      sqlRuntime.begin(async (tx) => {
        await tx.unsafe("set local role postgres");
      }),
      "42501",
    );
  });

  it("dos transacciones seguidas en el mismo cliente no heredan claims ni rol", async () => {
    const sqlRuntime = obtenerSqlRuntime();
    expect(obtenerSqlRuntime()).toBe(sqlRuntime);

    const primera = (
      await conUsuario(ids.usuarios.ownerA, (db) =>
        consultar<{ uid: string | null }>(
          db,
          sql`select auth.uid()::text as uid`,
        ),
      )
    )[0];
    expect(primera.uid).toBe(ids.usuarios.ownerA);

    const despuesDeUsuario = await sqlRuntime.begin(async (tx) => {
      const filas = await tx<
        {
          usuario: string;
          sesion: string;
          claims: string | null;
        }[]
      >`
        select
          current_user::text as usuario,
          session_user::text as sesion,
          current_setting('request.jwt.claims', true) as claims
      `;
      await tx.unsafe("set local role authenticated");
      const [identidad] = await tx<{ uid: string | null }[]>`
        select auth.uid()::text as uid
      `;
      return { ...filas[0], uid: identidad.uid };
    });
    expect(despuesDeUsuario.usuario).toBe("app_runtime");
    expect(despuesDeUsuario.sesion).toBe("app_runtime");
    expect(despuesDeUsuario.uid).toBeNull();
    // Un GUC personalizado vaciado al terminar la transacción queda como ''
    // (o NULL si nunca se definió); nunca conserva los claims anteriores.
    expect(despuesDeUsuario.claims ?? "").toBe("");

    await conAnonimo((db) =>
      consultar(
        db,
        sql`select current_setting('request.jwt.claims', true) as claims`,
      ),
    );

    const despuesDeAnonimo = await sqlRuntime.begin(async (tx) => {
      const filas = await tx<
        {
          usuario: string;
          sesion: string;
          claims: string | null;
        }[]
      >`
        select
          current_user::text as usuario,
          session_user::text as sesion,
          current_setting('request.jwt.claims', true) as claims
      `;
      await tx.unsafe("set local role authenticated");
      const [identidad] = await tx<{ uid: string | null }[]>`
        select auth.uid()::text as uid
      `;
      return { ...filas[0], uid: identidad.uid };
    });
    expect(despuesDeAnonimo.usuario).toBe("app_runtime");
    expect(despuesDeAnonimo.sesion).toBe("app_runtime");
    expect(despuesDeAnonimo.uid).toBeNull();
    expect(despuesDeAnonimo.claims ?? "").toBe("");

    await esperarCodigoError(
      sqlRuntime.unsafe("select id from public.businesses limit 1"),
      "42501",
    );
  });

  it("los claims se pasan como parámetro a set_config y no se concatenan", async () => {
    const intentoInyeccion = `x'); update public.businesses set nombre = 'inyectado'; --`;
    const claims = (
      await conUsuario(intentoInyeccion, (db) =>
        consultar<{ claims: string | null }>(
          db,
          sql`select current_setting('request.jwt.claims', true) as claims`,
        ),
      )
    )[0].claims;
    expect(JSON.parse(claims ?? "{}")).toEqual({ sub: intentoInyeccion });

    const negocios = await filasMigracion<{ nombre: string }>(
      sqlMig()`
      select nombre from public.businesses
      where id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
      order by id
    `,
    );
    expect(negocios.map((n) => n.nombre).sort()).toEqual(
      [`${datos.negocioA} actualizado`, datos.negocioB].sort(),
    );
  });
});
