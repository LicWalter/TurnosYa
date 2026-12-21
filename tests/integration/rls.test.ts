import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { obtenerSqlRuntime } from "@/lib/db";
import { conAnonimo, conUsuario } from "@/lib/db/tenant";
import {
  conectarMigracion,
  consultar,
  crearUsuarioAuth,
  esperarCodigoError,
  filasMigracion,
  hashToken,
  telefonoColombiano,
} from "./soporte";

const TABLAS_NEGOCIO = [
  "businesses",
  "members",
  "subscriptions",
  "services",
  "member_services",
  "working_hours",
  "time_off",
  "customers",
  "appointments",
  "reminders",
  "appointment_tokens",
  "rate_limits",
] as const;
const TABLAS = [...TABLAS_NEGOCIO, "webhook_events"] as const;
type Tabla = (typeof TABLAS)[number];

const TABLAS_NUEVAS = [
  "services",
  "member_services",
  "working_hours",
  "time_off",
  "customers",
  "appointments",
  "reminders",
  "appointment_tokens",
  "rate_limits",
  "webhook_events",
] as const;
type TablaNueva = (typeof TABLAS_NUEVAS)[number];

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

const POLITICAS_NUEVAS: Record<
  Exclude<TablaNueva, "webhook_events">,
  ReadonlyArray<readonly [string, string]>
> = {
  services: [
    ["services_insert_owner", "INSERT"],
    ["services_select_members", "SELECT"],
    ["services_update_owner", "UPDATE"],
  ],
  member_services: [
    ["member_services_delete_owner", "DELETE"],
    ["member_services_insert_owner", "INSERT"],
    ["member_services_select_owner_or_self", "SELECT"],
  ],
  working_hours: [
    ["working_hours_delete_owner", "DELETE"],
    ["working_hours_insert_owner", "INSERT"],
    ["working_hours_select_owner_or_self", "SELECT"],
    ["working_hours_update_owner", "UPDATE"],
  ],
  time_off: [
    ["time_off_delete_owner", "DELETE"],
    ["time_off_insert_owner", "INSERT"],
    ["time_off_select_owner_or_self", "SELECT"],
    ["time_off_update_owner", "UPDATE"],
  ],
  customers: [
    ["customers_insert_owner", "INSERT"],
    ["customers_select_owner", "SELECT"],
    ["customers_update_owner", "UPDATE"],
  ],
  appointments: [
    ["appointments_insert_owner", "INSERT"],
    ["appointments_select_owner_or_member", "SELECT"],
    ["appointments_update_owner_or_member", "UPDATE"],
  ],
  reminders: [
    ["reminders_insert_owner", "INSERT"],
    ["reminders_select_owner", "SELECT"],
    ["reminders_update_owner", "UPDATE"],
  ],
  appointment_tokens: [
    ["appointment_tokens_insert_owner", "INSERT"],
    ["appointment_tokens_select_owner", "SELECT"],
    ["appointment_tokens_update_owner", "UPDATE"],
  ],
  rate_limits: [["rate_limits_select_owner", "SELECT"]],
};

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

const ids = {
  usuarios: {
    ownerA: randomUUID(),
    staffA: randomUUID(),
    staffA2: randomUUID(),
    ownerB: randomUUID(),
    staffB: randomUUID(),
  },
  negocios: {
    a: randomUUID(),
    b: randomUUID(),
  },
  miembros: {
    ownerA: randomUUID(),
    staffA: randomUUID(),
    staffA2: randomUUID(),
    ownerB: randomUUID(),
    staffB: randomUUID(),
  },
  suscripciones: {
    a: randomUUID(),
    b: randomUUID(),
  },
  servicios: {
    a1: randomUUID(),
    a2: randomUUID(),
    b1: randomUUID(),
  },
  clientes: {
    a: randomUUID(),
    b: randomUUID(),
  },
  citas: {
    staffA: randomUUID(),
    staffA2: randomUUID(),
    ownerA: randomUUID(),
    b: randomUUID(),
  },
  recordatorios: {
    a: randomUUID(),
    b: randomUUID(),
  },
  tokens: {
    a: randomUUID(),
    b: randomUUID(),
  },
};

const datos = {
  proveedorWebhook: `rls-${runId}`,
  telefonoA: telefonoColombiano(),
  telefonoB: telefonoColombiano(),
};

// Servicio creado por el owner A en una prueba anterior; los servicios no se
// borran (solo se desactivan), así que sigue visible para el staff.
const servicioTemporalA = randomUUID();

let sqlMigracion: Sql | undefined;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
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
  sqlMigracion = conectarMigracion();

  for (const [nombre, id] of Object.entries(ids.usuarios)) {
    await crearUsuarioAuth(
      sqlMig(),
      id,
      `rls-${nombre.toLowerCase()}-${runId}@ejemplo.test`,
    );
  }

  await sqlMig()`
    insert into public.businesses (id, nombre, slug)
    values
      (${ids.negocios.a}::uuid, ${`Negocio RLS A ${runId}`}, ${`rls-a-${runId}`}),
      (${ids.negocios.b}::uuid, ${`Negocio RLS B ${runId}`}, ${`rls-b-${runId}`})
  `;

  await sqlMig()`
    insert into public.subscriptions (id, business_id, plan, estado)
    values
      (${ids.suscripciones.a}::uuid, ${ids.negocios.a}::uuid, 'gratis', 'prueba'),
      (${ids.suscripciones.b}::uuid, ${ids.negocios.b}::uuid, 'pro', 'activa')
  `;

  await sqlMig()`
    insert into public.members (id, business_id, user_id, rol, nombre)
    values
      (${ids.miembros.ownerA}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.ownerA}::uuid, 'owner', 'Owner A'),
      (${ids.miembros.staffA}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.staffA}::uuid, 'staff', 'Staff A'),
      (${ids.miembros.staffA2}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.staffA2}::uuid, 'staff', 'Staff A2'),
      (${ids.miembros.ownerB}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.ownerB}::uuid, 'owner', 'Owner B'),
      (${ids.miembros.staffB}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.staffB}::uuid, 'staff', 'Staff B')
  `;

  await sqlMig()`
    insert into public.services (id, business_id, nombre, duracion_min, precio_centavos)
    values
      (${ids.servicios.a1}::uuid, ${ids.negocios.a}::uuid, 'Servicio A1', 30, 5000000),
      (${ids.servicios.a2}::uuid, ${ids.negocios.a}::uuid, 'Servicio A2', 45, 7000000),
      (${ids.servicios.b1}::uuid, ${ids.negocios.b}::uuid, 'Servicio B1', 30, 6000000)
  `;

  await sqlMig()`
    insert into public.member_services (business_id, member_id, service_id)
    values
      (${ids.negocios.a}::uuid, ${ids.miembros.ownerA}::uuid, ${ids.servicios.a1}::uuid),
      (${ids.negocios.a}::uuid, ${ids.miembros.staffA}::uuid, ${ids.servicios.a1}::uuid),
      (${ids.negocios.a}::uuid, ${ids.miembros.staffA2}::uuid, ${ids.servicios.a1}::uuid),
      (${ids.negocios.b}::uuid, ${ids.miembros.staffB}::uuid, ${ids.servicios.b1}::uuid)
  `;

  await sqlMig()`
    insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
    values
      (${ids.negocios.a}::uuid, ${ids.miembros.ownerA}::uuid, 1, '09:00', '12:00'),
      (${ids.negocios.a}::uuid, ${ids.miembros.staffA}::uuid, 1, '09:00', '12:00'),
      (${ids.negocios.a}::uuid, ${ids.miembros.staffA2}::uuid, 1, '09:00', '12:00'),
      (${ids.negocios.b}::uuid, ${ids.miembros.staffB}::uuid, 1, '09:00', '12:00')
  `;

  await sqlMig()`
    insert into public.time_off (business_id, member_id, inicio, fin, motivo)
    values
      (
        ${ids.negocios.a}::uuid,
        ${ids.miembros.staffA}::uuid,
        '2030-05-10T12:00:00Z'::timestamptz,
        '2030-05-10T13:00:00Z'::timestamptz,
        'Almuerzo A'
      ),
      (
        ${ids.negocios.a}::uuid,
        ${ids.miembros.staffA2}::uuid,
        '2030-05-10T12:00:00Z'::timestamptz,
        '2030-05-10T13:00:00Z'::timestamptz,
        'Almuerzo A2'
      ),
      (
        ${ids.negocios.b}::uuid,
        ${ids.miembros.staffB}::uuid,
        '2030-05-10T12:00:00Z'::timestamptz,
        '2030-05-10T13:00:00Z'::timestamptz,
        'Almuerzo B'
      )
  `;

  await sqlMig()`
    insert into public.customers (id, business_id, nombre, telefono, autoriza_datos)
    values
      (${ids.clientes.a}::uuid, ${ids.negocios.a}::uuid, 'Cliente A', ${datos.telefonoA}, true),
      (${ids.clientes.b}::uuid, ${ids.negocios.b}::uuid, 'Cliente B', ${datos.telefonoB}, true)
  `;

  await sqlMig()`
    insert into public.appointments (
      id, business_id, customer_id, member_id, service_id,
      servicio_nombre, duracion_min, precio_centavos, inicio, fin
    )
    values
      (
        ${ids.citas.staffA}::uuid, ${ids.negocios.a}::uuid, ${ids.clientes.a}::uuid,
        ${ids.miembros.staffA}::uuid, ${ids.servicios.a1}::uuid,
        'Servicio A1', 30, 5000000,
        '2030-04-10T10:00:00Z'::timestamptz, '2030-04-10T10:30:00Z'::timestamptz
      ),
      (
        ${ids.citas.staffA2}::uuid, ${ids.negocios.a}::uuid, ${ids.clientes.a}::uuid,
        ${ids.miembros.staffA2}::uuid, ${ids.servicios.a1}::uuid,
        'Servicio A1', 30, 5000000,
        '2030-04-10T10:00:00Z'::timestamptz, '2030-04-10T10:30:00Z'::timestamptz
      ),
      (
        ${ids.citas.ownerA}::uuid, ${ids.negocios.a}::uuid, ${ids.clientes.a}::uuid,
        ${ids.miembros.ownerA}::uuid, ${ids.servicios.a1}::uuid,
        'Servicio A1', 30, 5000000,
        '2030-04-10T10:00:00Z'::timestamptz, '2030-04-10T10:30:00Z'::timestamptz
      ),
      (
        ${ids.citas.b}::uuid, ${ids.negocios.b}::uuid, ${ids.clientes.b}::uuid,
        ${ids.miembros.staffB}::uuid, ${ids.servicios.b1}::uuid,
        'Servicio B1', 30, 6000000,
        '2030-04-10T10:00:00Z'::timestamptz, '2030-04-10T10:30:00Z'::timestamptz
      )
  `;

  await sqlMig()`
    insert into public.reminders (
      id, business_id, appointment_id, canal, tipo, programado_para
    )
    values
      (
        ${ids.recordatorios.a}::uuid, ${ids.negocios.a}::uuid, ${ids.citas.staffA}::uuid,
        'correo', 'confirmacion', '2030-04-10T09:00:00Z'::timestamptz
      ),
      (
        ${ids.recordatorios.b}::uuid, ${ids.negocios.b}::uuid, ${ids.citas.b}::uuid,
        'correo', 'confirmacion', '2030-04-10T09:00:00Z'::timestamptz
      )
  `;

  await sqlMig()`
    insert into public.appointment_tokens (
      id, business_id, appointment_id, token_hash, proposito, expira_en
    )
    values
      (
        ${ids.tokens.a}::uuid, ${ids.negocios.a}::uuid, ${ids.citas.staffA}::uuid,
        ${hashToken()}, 'gestion', '2030-05-01T00:00:00Z'::timestamptz
      ),
      (
        ${ids.tokens.b}::uuid, ${ids.negocios.b}::uuid, ${ids.citas.b}::uuid,
        ${hashToken()}, 'gestion', '2030-05-01T00:00:00Z'::timestamptz
      )
  `;

  await sqlMig()`
    insert into public.webhook_events (proveedor, event_id, tipo, payload)
    values (${datos.proveedorWebhook}, 'evt-rls-1', 'prueba', '{"origen":"test"}'::jsonb)
  `;

  await sqlMig()`
    insert into public.rate_limits (business_id, clave, ventana_inicio, contador)
    values
      (${ids.negocios.a}::uuid, ${"a".repeat(64)}, '2030-04-10T10:00:00Z'::timestamptz, 3),
      (${ids.negocios.b}::uuid, ${"b".repeat(64)}, '2030-04-10T10:00:00Z'::timestamptz, 5)
  `;
});

afterAll(async () => {
  if (!sqlMigracion) {
    return;
  }
  try {
    await sqlMig()`
      delete from public.rate_limits
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.appointment_tokens
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.reminders
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.appointments
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.member_services
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.working_hours
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.time_off
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.customers
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.services
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.subscriptions
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.members
      where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from public.webhook_events
      where proveedor = ${datos.proveedorWebhook}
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
        ${ids.usuarios.staffA2}::uuid,
        ${ids.usuarios.ownerB}::uuid,
        ${ids.usuarios.staffB}::uuid
      )
    `;
  } finally {
    await sqlMigracion.end();
    sqlMigracion = undefined;
  }
});

describe("esquema RLS, políticas y privilegios de la Fase 3", () => {
  it("todas las tablas y webhook_events tienen RLS activa y políticas solo para authenticated", async () => {
    const rls = await filasMigracion<{
      relname: string;
      relrowsecurity: boolean;
    }>(
      sqlMig()`
        select c.relname, c.relrowsecurity
        from pg_catalog.pg_class c
        where c.relnamespace = 'public'::regnamespace
          and c.relkind in ('r', 'p')
          and c.relname in ('businesses', 'members', 'subscriptions', 'services',
            'member_services', 'working_hours', 'time_off', 'customers',
            'appointments', 'reminders', 'appointment_tokens', 'rate_limits',
            'webhook_events')
        order by c.relname
      `,
    );
    expect(rls).toHaveLength(TABLAS.length);
    for (const tabla of rls) {
      expect(tabla, `${tabla.relname} debe tener RLS activa`).toMatchObject({
        relrowsecurity: true,
      });
    }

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
        order by tablename, policyname
      `,
    );
    for (const politica of politicas) {
      expect(politica.roles, `${politica.policyname}`).toEqual([
        "authenticated",
      ]);
    }

    const deTablasNuevas = politicas
      .filter((politica) =>
        (TABLAS_NUEVAS as readonly string[]).includes(politica.tablename),
      )
      .map(({ tablename, policyname, cmd }) => ({
        tablename,
        policyname,
        cmd,
      }));
    const esperadas = Object.entries(POLITICAS_NUEVAS)
      .flatMap(([tablename, lista]) =>
        lista.map(([policyname, cmd]) => ({ tablename, policyname, cmd })),
      )
      .sort((a, b) =>
        `${a.tablename}.${a.policyname}` < `${b.tablename}.${b.policyname}`
          ? -1
          : `${a.tablename}.${a.policyname}` > `${b.tablename}.${b.policyname}`
            ? 1
            : 0,
      );
    expect(
      deTablasNuevas.sort((a, b) =>
        `${a.tablename}.${a.policyname}` < `${b.tablename}.${b.policyname}`
          ? -1
          : `${a.tablename}.${a.policyname}` > `${b.tablename}.${b.policyname}`
            ? 1
            : 0,
      ),
    ).toEqual(esperadas);
    expect(
      politicas.filter((politica) => politica.tablename === "webhook_events"),
    ).toEqual([]);
  });

  it("cada tabla de negocio nueva tiene al menos una política y todas las políticas públicas son de authenticated", async () => {
    const politicas = await filasMigracion<{
      tablename: string;
      roles: string[];
    }>(
      sqlMig()`
        select tablename, roles::text[] as roles
        from pg_catalog.pg_policies
        where schemaname = 'public'
      `,
    );
    for (const tabla of TABLAS_NEGOCIO) {
      expect(
        politicas.some((politica) => politica.tablename === tabla),
        `${tabla} debe tener al menos una política`,
      ).toBe(true);
    }
    expect(
      politicas.every(
        (politica) =>
          politica.roles.length === 1 && politica.roles[0] === "authenticated",
      ),
    ).toBe(true);
  });

  it("privilegios mínimos por tabla: authenticated solo lo necesario, anon y app_runtime nada", async () => {
    const esperadoAuthenticated: Record<
      Tabla,
      Record<PrivilegioTabla, boolean>
    > = {
      businesses: mapaPrivilegios(["SELECT", "UPDATE"]),
      members: mapaPrivilegios(["SELECT", "INSERT", "UPDATE", "DELETE"]),
      subscriptions: mapaPrivilegios(["SELECT"]),
      services: mapaPrivilegios(["SELECT", "INSERT", "UPDATE"]),
      member_services: mapaPrivilegios(["SELECT", "INSERT", "DELETE"]),
      working_hours: mapaPrivilegios(["SELECT", "INSERT", "UPDATE", "DELETE"]),
      time_off: mapaPrivilegios(["SELECT", "INSERT", "UPDATE", "DELETE"]),
      customers: mapaPrivilegios(["SELECT", "INSERT", "UPDATE"]),
      appointments: mapaPrivilegios(["SELECT", "INSERT", "UPDATE"]),
      reminders: mapaPrivilegios(["SELECT", "INSERT", "UPDATE"]),
      appointment_tokens: mapaPrivilegios(["SELECT", "INSERT", "UPDATE"]),
      rate_limits: mapaPrivilegios(["SELECT"]),
      webhook_events: mapaPrivilegios([]),
    };
    const todosFalsos = mapaPrivilegios([]);

    for (const tabla of TABLAS) {
      expect(
        await privilegiosDe("authenticated", tabla),
        `authenticated en ${tabla}`,
      ).toEqual(esperadoAuthenticated[tabla]);
      expect(await privilegiosDe("anon", tabla), `anon en ${tabla}`).toEqual(
        todosFalsos,
      );
      expect(
        await privilegiosDe("app_runtime", tabla),
        `app_runtime en ${tabla}`,
      ).toEqual(todosFalsos);
    }

    const [privilegiosHelper] = await sqlMig()<
      {
        authenticated: boolean;
        anon: boolean;
        app_runtime: boolean;
      }[]
    >`
      select
        has_function_privilege('authenticated', 'private.is_member_of_user(uuid)', 'EXECUTE') as authenticated,
        has_function_privilege('anon', 'private.is_member_of_user(uuid)', 'EXECUTE') as anon,
        has_function_privilege('app_runtime', 'private.is_member_of_user(uuid)', 'EXECUTE') as app_runtime
    `;
    expect(privilegiosHelper).toEqual({
      authenticated: true,
      anon: false,
      app_runtime: false,
    });

    const [funcion] = await filasMigracion<{
      prosecdef: boolean;
      proconfig: string[] | null;
    }>(
      sqlMig()`
        select p.prosecdef, p.proconfig
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'private'
          and p.proname = 'is_member_of_user'
      `,
    );
    expect(funcion.prosecdef).toBe(true);
    expect(funcion.proconfig ?? []).toEqual(
      expect.arrayContaining([expect.stringMatching(/^search_path=/)]),
    );
  });

  it("webhook_events está en RLS y no tiene privilegios para los roles de la app", async () => {
    for (const rol of ["anon", "authenticated", "app_runtime"]) {
      expect(await privilegiosDe(rol, "webhook_events")).toEqual(
        mapaPrivilegios([]),
      );
    }
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(db, sql`select id from public.webhook_events limit 1`),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
            insert into public.webhook_events (proveedor, event_id)
            values (${`rls-intruso-${runId}`}, 'evt-intruso')
          `,
        ),
      ),
      "42501",
    );
  });
});

describe("aislamiento de lectura con app_runtime", () => {
  it("el owner A solo lee datos de A en todas las tablas nuevas", async () => {
    const lectura = await conUsuario(ids.usuarios.ownerA, async (db) => {
      const servicios = await consultar<{ id: string }>(
        db,
        sql`select id from public.services`,
      );
      const asignaciones = await consultar<{
        business_id: string;
        member_id: string;
      }>(db, sql`select business_id, member_id from public.member_services`);
      const horarios = await consultar<{
        business_id: string;
        member_id: string;
      }>(db, sql`select business_id, member_id from public.working_hours`);
      const bloqueos = await consultar<{
        business_id: string;
        member_id: string;
      }>(db, sql`select business_id, member_id from public.time_off`);
      const clientes = await consultar<{ id: string }>(
        db,
        sql`select id from public.customers`,
      );
      const citas = await consultar<{ id: string }>(
        db,
        sql`select id from public.appointments`,
      );
      const recordatorios = await consultar<{ id: string }>(
        db,
        sql`select id from public.reminders`,
      );
      const tokens = await consultar<{ id: string }>(
        db,
        sql`select id from public.appointment_tokens`,
      );
      return {
        servicios,
        asignaciones,
        horarios,
        bloqueos,
        clientes,
        citas,
        recordatorios,
        tokens,
      };
    });

    expect(lectura.servicios.map((s) => s.id).sort()).toEqual(
      [ids.servicios.a1, ids.servicios.a2].sort(),
    );
    expect(
      lectura.asignaciones.every((f) => f.business_id === ids.negocios.a),
    ).toBe(true);
    expect(
      lectura.asignaciones.some((f) => f.member_id === ids.miembros.staffB),
    ).toBe(false);
    expect(
      lectura.horarios.every((f) => f.business_id === ids.negocios.a),
    ).toBe(true);
    expect(
      lectura.horarios.some((f) => f.member_id === ids.miembros.staffB),
    ).toBe(false);
    expect(
      lectura.bloqueos.every((f) => f.business_id === ids.negocios.a),
    ).toBe(true);
    expect(
      lectura.bloqueos.some((f) => f.member_id === ids.miembros.staffB),
    ).toBe(false);
    expect(lectura.clientes.map((c) => c.id)).toEqual([ids.clientes.a]);
    expect(lectura.citas.map((c) => c.id).sort()).toEqual(
      [ids.citas.staffA, ids.citas.staffA2, ids.citas.ownerA].sort(),
    );
    expect(lectura.recordatorios.map((r) => r.id)).toEqual([
      ids.recordatorios.a,
    ]);
    expect(lectura.tokens.map((t) => t.id)).toEqual([ids.tokens.a]);
  });

  it("solo el owner lee los contadores de rate_limits de su negocio", async () => {
    const leer = (usuarioId: string) =>
      conUsuario(usuarioId, (db) =>
        consultar<{ business_id: string; clave: string; contador: number }>(
          db,
          sql`select business_id, clave, contador from public.rate_limits`,
        ),
      );
    expect(await leer(ids.usuarios.ownerA)).toEqual([
      {
        business_id: ids.negocios.a,
        clave: "a".repeat(64),
        contador: 3,
      },
    ]);
    expect(await leer(ids.usuarios.ownerB)).toEqual([
      {
        business_id: ids.negocios.b,
        clave: "b".repeat(64),
        contador: 5,
      },
    ]);
    expect(await leer(ids.usuarios.staffA)).toEqual([]);
    expect(await leer(ids.usuarios.staffB)).toEqual([]);
  });

  it("el owner B solo lee datos de B y no los de A", async () => {
    const lectura = await conUsuario(ids.usuarios.ownerB, async (db) => {
      const servicios = await consultar<{ id: string }>(
        db,
        sql`select id from public.services`,
      );
      const asignaciones = await consultar<{ business_id: string }>(
        db,
        sql`select business_id from public.member_services`,
      );
      const horarios = await consultar<{ business_id: string }>(
        db,
        sql`select business_id from public.working_hours`,
      );
      const bloqueos = await consultar<{ business_id: string }>(
        db,
        sql`select business_id from public.time_off`,
      );
      const clientes = await consultar<{ id: string }>(
        db,
        sql`select id from public.customers`,
      );
      const citas = await consultar<{ id: string }>(
        db,
        sql`select id from public.appointments`,
      );
      const recordatorios = await consultar<{ id: string }>(
        db,
        sql`select id from public.reminders`,
      );
      const tokens = await consultar<{ id: string }>(
        db,
        sql`select id from public.appointment_tokens`,
      );
      return {
        servicios,
        asignaciones,
        horarios,
        bloqueos,
        clientes,
        citas,
        recordatorios,
        tokens,
      };
    });

    expect(lectura.servicios.map((s) => s.id)).toEqual([ids.servicios.b1]);
    expect(
      lectura.asignaciones.every((f) => f.business_id === ids.negocios.b),
    ).toBe(true);
    expect(
      lectura.horarios.every((f) => f.business_id === ids.negocios.b),
    ).toBe(true);
    expect(
      lectura.bloqueos.every((f) => f.business_id === ids.negocios.b),
    ).toBe(true);
    expect(lectura.clientes.map((c) => c.id)).toEqual([ids.clientes.b]);
    expect(lectura.citas.map((c) => c.id)).toEqual([ids.citas.b]);
    expect(lectura.recordatorios.map((r) => r.id)).toEqual([
      ids.recordatorios.b,
    ]);
    expect(lectura.tokens.map((t) => t.id)).toEqual([ids.tokens.b]);
  });

  it("anon no lee ninguna tabla nueva ni webhook_events", async () => {
    for (const tabla of TABLAS) {
      await esperarCodigoError(
        conAnonimo((db) =>
          consultar(db, sql.raw(`select * from public.${tabla} limit 1`)),
        ),
        "42501",
      );
    }
  });

  it("app_runtime no lee tablas nuevas sin SET ROLE", async () => {
    const sqlRuntime = obtenerSqlRuntime();
    for (const tabla of TABLAS) {
      await esperarCodigoError(
        sqlRuntime.unsafe(`select * from public.${tabla} limit 1`),
        "42501",
      );
    }
  });
});

describe("escrituras y políticas RLS por rol", () => {
  it("owner A gestiona servicios, asignaciones, horarios y bloqueos solo de A", async () => {
    const servicioTemporal = servicioTemporalA;
    await conUsuario(ids.usuarios.ownerA, async (db) => {
      await consultar(
        db,
        sql`
          insert into public.services (id, business_id, nombre, duracion_min, precio_centavos)
          values (
            ${servicioTemporal}::uuid,
            ${ids.negocios.a}::uuid,
            'Servicio temporal A',
            20,
            3000000
          )
          returning id
        `,
      );
      await consultar(
        db,
        sql`
          insert into public.member_services (business_id, member_id, service_id)
          values (
            ${ids.negocios.a}::uuid,
            ${ids.miembros.ownerA}::uuid,
            ${ids.servicios.a2}::uuid
          )
          returning member_id
        `,
      );
      await consultar(
        db,
        sql`
          insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
          values (
            ${ids.negocios.a}::uuid,
            ${ids.miembros.ownerA}::uuid,
            4,
            '09:00',
            '10:00'
          )
          returning id
        `,
      );
      await consultar(
        db,
        sql`
          insert into public.time_off (business_id, member_id, inicio, fin, motivo)
          values (
            ${ids.negocios.a}::uuid,
            ${ids.miembros.ownerA}::uuid,
            '2030-05-11T12:00:00Z'::timestamptz,
            '2030-05-11T13:00:00Z'::timestamptz,
            'Bloqueo temporal A'
          )
          returning id
        `,
      );
      // Actualiza su propio servicio y el negocio no se altera en B.
      await consultar(
        db,
        sql`
          update public.services
          set precio_centavos = 3100000
          where id = ${servicioTemporal}::uuid
          returning id
        `,
      );
      // Borra la asignación temporal creada arriba.
      await consultar(
        db,
        sql`
          delete from public.member_services
          where member_id = ${ids.miembros.ownerA}::uuid
            and service_id = ${ids.servicios.a2}::uuid
          returning member_id
        `,
      );
    });

    // Lo insertado en A quedó y lo de B está intacto.
    const [servicio] = await filasMigracion<{
      business_id: string;
      precio_centavos: number;
    }>(
      sqlMig()`
        select business_id, precio_centavos
        from public.services
        where id = ${servicioTemporal}::uuid
      `,
    );
    expect(servicio).toEqual({
      business_id: ids.negocios.a,
      precio_centavos: 3100000,
    });

    const actualizaciones = await conUsuario(
      ids.usuarios.ownerA,
      async (db) => {
        const servicioB = await consultar<{ id: string }>(
          db,
          sql`
          update public.services
          set nombre = 'Hackeado'
          where id = ${ids.servicios.b1}::uuid
          returning id
        `,
        );
        const horarioB = await consultar<{ id: string }>(
          db,
          sql`
          update public.working_hours
          set hora_fin = '13:00'
          where business_id = ${ids.negocios.b}::uuid
          returning id
        `,
        );
        const bloqueoB = await consultar<{ id: string }>(
          db,
          sql`
          delete from public.time_off
          where business_id = ${ids.negocios.b}::uuid
          returning id
        `,
        );
        const asignacionB = await consultar<{ member_id: string }>(
          db,
          sql`
          delete from public.member_services
          where business_id = ${ids.negocios.b}::uuid
          returning member_id
        `,
        );
        return { servicioB, horarioB, bloqueoB, asignacionB };
      },
    );
    expect(actualizaciones).toEqual({
      servicioB: [],
      horarioB: [],
      bloqueoB: [],
      asignacionB: [],
    });

    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
            insert into public.services (business_id, nombre, duracion_min, precio_centavos)
            values (${ids.negocios.b}::uuid, 'Intruso', 30, 100)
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
            insert into public.member_services (business_id, member_id, service_id)
            values (
              ${ids.negocios.b}::uuid,
              ${ids.miembros.staffB}::uuid,
              ${ids.servicios.b1}::uuid
            )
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
            insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
            values (
              ${ids.negocios.b}::uuid,
              ${ids.miembros.staffB}::uuid,
              5,
              '09:00',
              '10:00'
            )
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
            insert into public.time_off (business_id, member_id, inicio, fin)
            values (
              ${ids.negocios.b}::uuid,
              ${ids.miembros.staffB}::uuid,
              '2030-05-12T12:00:00Z'::timestamptz,
              '2030-05-12T13:00:00Z'::timestamptz
            )
          `,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`delete from public.services where id = ${servicioTemporal}::uuid returning id`,
        ),
      ),
      "42501",
    );

    const [servicioB] = await filasMigracion<{ nombre: string }>(
      sqlMig()`select nombre from public.services where id = ${ids.servicios.b1}::uuid`,
    );
    expect(servicioB.nombre).toBe("Servicio B1");
    const [bloqueosB] = await filasMigracion<{ total: number }>(
      sqlMig()`
        select count(*)::int as total
        from public.time_off
        where business_id = ${ids.negocios.b}::uuid
      `,
    );
    expect(bloqueosB.total).toBe(1);
    const [asignacionesB] = await filasMigracion<{ total: number }>(
      sqlMig()`
        select count(*)::int as total
        from public.member_services
        where business_id = ${ids.negocios.b}::uuid
      `,
    );
    expect(asignacionesB.total).toBe(1);
  });

  it("owner A gestiona clientes y citas solo de A y las citas nuevas nacen confirmadas", async () => {
    const clienteTemporal = randomUUID();
    const citaTemporal = randomUUID();
    await conUsuario(ids.usuarios.ownerA, async (db) => {
      await consultar(
        db,
        sql`
          insert into public.customers (
            id, business_id, nombre, telefono, autoriza_datos
          )
          values (
            ${clienteTemporal}::uuid,
            ${ids.negocios.a}::uuid,
            'Cliente temporal A',
            ${telefonoColombiano()},
            true
          )
          returning id
        `,
      );
      await consultar(
        db,
        sql`
          insert into public.appointments (
            id, business_id, customer_id, member_id, service_id,
            servicio_nombre, duracion_min, precio_centavos, inicio, fin
          )
          values (
            ${citaTemporal}::uuid,
            ${ids.negocios.a}::uuid,
            ${clienteTemporal}::uuid,
            ${ids.miembros.ownerA}::uuid,
            ${ids.servicios.a1}::uuid,
            'Servicio A1',
            30,
            5000000,
            '2030-04-12T10:00:00Z'::timestamptz,
            '2030-04-12T10:30:00Z'::timestamptz
          )
          returning id, estado
        `,
      );
      await consultar(
        db,
        sql`
          update public.customers
          set notas = 'Nota desde owner A'
          where id = ${ids.clientes.a}::uuid
          returning id
        `,
      );
      await consultar(
        db,
        sql`
          update public.appointments
          set estado = 'atendida', precio_final_centavos = 5200000
          where id = ${ids.citas.ownerA}::uuid
          returning id
        `,
      );
    });

    const [citaCreada] = await filasMigracion<{ estado: string }>(
      sqlMig()`
        select estado from public.appointments where id = ${citaTemporal}::uuid
      `,
    );
    expect(citaCreada.estado).toBe("confirmada");
    const [clienteCreado] = await filasMigracion<{ business_id: string }>(
      sqlMig()`
        select business_id from public.customers where id = ${clienteTemporal}::uuid
      `,
    );
    expect(clienteCreado.business_id).toBe(ids.negocios.a);

    const bloqueado = await conUsuario(ids.usuarios.ownerA, async (db) => {
      const clienteB = await consultar<{ id: string }>(
        db,
        sql`
          update public.customers
          set notas = 'Hackeado'
          where id = ${ids.clientes.b}::uuid
          returning id
        `,
      );
      const citaB = await consultar<{ id: string }>(
        db,
        sql`
          update public.appointments
          set estado = 'cancelada'
          where id = ${ids.citas.b}::uuid
          returning id
        `,
      );
      return { clienteB, citaB };
    });
    expect(bloqueado).toEqual({ clienteB: [], citaB: [] });

    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
            insert into public.customers (business_id, nombre, telefono)
            values (${ids.negocios.b}::uuid, 'Intruso', ${telefonoColombiano()})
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
            insert into public.appointments (
              business_id, customer_id, member_id, service_id,
              servicio_nombre, duracion_min, precio_centavos, inicio, fin
            )
            values (
              ${ids.negocios.b}::uuid,
              ${ids.clientes.b}::uuid,
              ${ids.miembros.staffB}::uuid,
              ${ids.servicios.b1}::uuid,
              'Servicio B1',
              30,
              6000000,
              '2030-04-12T11:00:00Z'::timestamptz,
              '2030-04-12T11:30:00Z'::timestamptz
            )
          `,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`delete from public.customers where id = ${clienteTemporal}::uuid returning id`,
        ),
      ),
      "42501",
    );

    const [clienteB] = await filasMigracion<{ notas: string | null }>(
      sqlMig()`
        select notas from public.customers where id = ${ids.clientes.b}::uuid
      `,
    );
    expect(clienteB.notas).toBeNull();
    const [citaB] = await filasMigracion<{ estado: string }>(
      sqlMig()`
        select estado from public.appointments where id = ${ids.citas.b}::uuid
      `,
    );
    expect(citaB.estado).toBe("confirmada");
  });

  it("owner A gestiona recordatorios y tokens solo de A", async () => {
    const recordatorioTemporal = randomUUID();
    const tokenTemporal = randomUUID();
    await conUsuario(ids.usuarios.ownerA, async (db) => {
      await consultar(
        db,
        sql`
          insert into public.reminders (
            id, business_id, appointment_id, canal, tipo, programado_para
          )
          values (
            ${recordatorioTemporal}::uuid,
            ${ids.negocios.a}::uuid,
            ${ids.citas.staffA}::uuid,
            'correo',
            '2h',
            '2030-04-10T08:00:00Z'::timestamptz
          )
          returning id
        `,
      );
      await consultar(
        db,
        sql`
          insert into public.appointment_tokens (
            id, business_id, appointment_id, token_hash, proposito, expira_en
          )
          values (
            ${tokenTemporal}::uuid,
            ${ids.negocios.a}::uuid,
            ${ids.citas.staffA}::uuid,
            ${hashToken()},
            'calendario',
            '2030-05-01T00:00:00Z'::timestamptz
          )
          returning id
        `,
      );
      await consultar(
        db,
        sql`
          update public.reminders
          set estado = 'cancelado'
          where id = ${recordatorioTemporal}::uuid
          returning id
        `,
      );
      await consultar(
        db,
        sql`
          update public.appointment_tokens
          set revocado_en = now()
          where id = ${tokenTemporal}::uuid
          returning id
        `,
      );
    });

    const bloqueado = await conUsuario(ids.usuarios.ownerA, async (db) => {
      const recordatorioB = await consultar<{ id: string }>(
        db,
        sql`
          update public.reminders
          set estado = 'cancelado'
          where id = ${ids.recordatorios.b}::uuid
          returning id
        `,
      );
      const tokenB = await consultar<{ id: string }>(
        db,
        sql`
          update public.appointment_tokens
          set revocado_en = now()
          where id = ${ids.tokens.b}::uuid
          returning id
        `,
      );
      return { recordatorioB, tokenB };
    });
    expect(bloqueado).toEqual({ recordatorioB: [], tokenB: [] });

    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
            insert into public.reminders (
              business_id, appointment_id, canal, tipo, programado_para
            )
            values (
              ${ids.negocios.b}::uuid,
              ${ids.citas.b}::uuid,
              'correo',
              '2h',
              '2030-04-10T08:00:00Z'::timestamptz
            )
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
            insert into public.appointment_tokens (
              business_id, appointment_id, token_hash, proposito, expira_en
            )
            values (
              ${ids.negocios.b}::uuid,
              ${ids.citas.b}::uuid,
              ${hashToken()},
              'gestion',
              '2030-05-01T00:00:00Z'::timestamptz
            )
          `,
        ),
      ),
      "42501",
    );

    const [recordatorioB] = await filasMigracion<{ estado: string }>(
      sqlMig()`select estado from public.reminders where id = ${ids.recordatorios.b}::uuid`,
    );
    expect(recordatorioB.estado).toBe("programado");
    const [tokenB] = await filasMigracion<{ revocado_en: Date | null }>(
      sqlMig()`
        select revocado_en from public.appointment_tokens where id = ${ids.tokens.b}::uuid
      `,
    );
    expect(tokenB.revocado_en).toBeNull();
  });

  it("staff A solo ve y actualiza sus propios horarios, bloqueos, asignaciones y citas", async () => {
    const lectura = await conUsuario(ids.usuarios.staffA, async (db) => {
      const servicios = await consultar<{ id: string }>(
        db,
        sql`select id from public.services`,
      );
      const asignaciones = await consultar<{ member_id: string }>(
        db,
        sql`select member_id from public.member_services`,
      );
      const horarios = await consultar<{ member_id: string }>(
        db,
        sql`select member_id from public.working_hours`,
      );
      const bloqueos = await consultar<{ member_id: string }>(
        db,
        sql`select member_id from public.time_off`,
      );
      const clientes = await consultar<{ id: string }>(
        db,
        sql`select id from public.customers`,
      );
      const citas = await consultar<{ id: string; member_id: string }>(
        db,
        sql`select id, member_id from public.appointments`,
      );
      const recordatorios = await consultar<{ id: string }>(
        db,
        sql`select id from public.reminders`,
      );
      const tokens = await consultar<{ id: string }>(
        db,
        sql`select id from public.appointment_tokens`,
      );
      const actualizada = await consultar<{
        id: string;
        estado: string;
        precio_final_centavos: number | null;
      }>(
        db,
        sql`
          update public.appointments
          set estado = 'atendida', precio_final_centavos = 5000000
          where id = ${ids.citas.staffA}::uuid
          returning id, estado, precio_final_centavos
        `,
      );
      return {
        servicios,
        asignaciones,
        horarios,
        bloqueos,
        clientes,
        citas,
        recordatorios,
        tokens,
        actualizada,
      };
    });

    expect(lectura.servicios.map((s) => s.id).sort()).toEqual(
      [ids.servicios.a1, ids.servicios.a2, servicioTemporalA].sort(),
    );
    expect(
      lectura.asignaciones.every((a) => a.member_id === ids.miembros.staffA),
    ).toBe(true);
    expect(lectura.asignaciones).toHaveLength(1);
    expect(
      lectura.horarios.every((h) => h.member_id === ids.miembros.staffA),
    ).toBe(true);
    expect(
      lectura.bloqueos.every((b) => b.member_id === ids.miembros.staffA),
    ).toBe(true);
    expect(lectura.clientes).toEqual([]);
    expect(lectura.citas).toEqual([
      { id: ids.citas.staffA, member_id: ids.miembros.staffA },
    ]);
    expect(lectura.recordatorios).toEqual([]);
    expect(lectura.tokens).toEqual([]);
    expect(lectura.actualizada).toEqual([
      {
        id: ids.citas.staffA,
        estado: "atendida",
        precio_final_centavos: 5000000,
      },
    ]);

    const propias = await conUsuario(ids.usuarios.staffA, async (db) => {
      const horario = await consultar<{ id: string }>(
        db,
        sql`
          update public.working_hours
          set hora_fin = '11:00'
          where business_id = ${ids.negocios.a}::uuid
          returning id
        `,
      );
      const bloqueo = await consultar<{ id: string }>(
        db,
        sql`
          update public.time_off
          set motivo = 'Editado por staff'
          where business_id = ${ids.negocios.a}::uuid
          returning id
        `,
      );
      const cliente = await consultar<{ id: string }>(
        db,
        sql`
          update public.customers
          set notas = 'Editado por staff'
          where id = ${ids.clientes.a}::uuid
          returning id
        `,
      );
      const citaAjena = await consultar<{ id: string }>(
        db,
        sql`
          update public.appointments
          set estado = 'no_asistio'
          where id = ${ids.citas.staffA2}::uuid
          returning id
        `,
      );
      const borrarAsignacion = await consultar<{ member_id: string }>(
        db,
        sql`
          delete from public.member_services
          where business_id = ${ids.negocios.a}::uuid
          returning member_id
        `,
      );
      return {
        horario,
        bloqueo,
        cliente,
        citaAjena,
        borrarAsignacion,
      };
    });
    expect(propias).toEqual({
      horario: [],
      bloqueo: [],
      cliente: [],
      citaAjena: [],
      borrarAsignacion: [],
    });

    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        consultar(
          db,
          sql`
            insert into public.member_services (business_id, member_id, service_id)
            values (
              ${ids.negocios.a}::uuid,
              ${ids.miembros.staffA}::uuid,
              ${ids.servicios.a2}::uuid
            )
          `,
        ),
      ),
      "42501",
    );

    // El staff no puede escribir ni siquiera en A vía INSERT/UPDATE/DELETE.
    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        consultar(
          db,
          sql`
            insert into public.services (business_id, nombre, duracion_min, precio_centavos)
            values (${ids.negocios.a}::uuid, 'Servicio de staff', 30, 100)
          `,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        consultar(
          db,
          sql`
            insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
            values (${ids.negocios.a}::uuid, ${ids.miembros.staffA}::uuid, 5, '09:00', '10:00')
          `,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        consultar(
          db,
          sql`
            insert into public.customers (business_id, nombre, telefono)
            values (${ids.negocios.a}::uuid, 'Cliente de staff', ${telefonoColombiano()})
          `,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        consultar(
          db,
          sql`
            insert into public.appointments (
              business_id, customer_id, member_id, service_id,
              servicio_nombre, duracion_min, precio_centavos, inicio, fin
            )
            values (
              ${ids.negocios.a}::uuid,
              ${ids.clientes.a}::uuid,
              ${ids.miembros.staffA}::uuid,
              ${ids.servicios.a1}::uuid,
              'Servicio A1',
              30,
              5000000,
              '2030-04-13T10:00:00Z'::timestamptz,
              '2030-04-13T10:30:00Z'::timestamptz
            )
          `,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        consultar(
          db,
          sql`
            update public.appointments
            set member_id = ${ids.miembros.staffA2}::uuid
            where id = ${ids.citas.staffA}::uuid
            returning id
          `,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        consultar(
          db,
          sql`
            insert into public.reminders (
              business_id, appointment_id, canal, tipo, programado_para
            )
            values (
              ${ids.negocios.a}::uuid,
              ${ids.citas.staffA}::uuid,
              'correo',
              '24h',
              '2030-04-09T10:00:00Z'::timestamptz
            )
          `,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        consultar(
          db,
          sql`
            insert into public.appointment_tokens (
              business_id, appointment_id, token_hash, proposito, expira_en
            )
            values (
              ${ids.negocios.a}::uuid,
              ${ids.citas.staffA}::uuid,
              ${hashToken()},
              'gestion',
              '2030-05-01T00:00:00Z'::timestamptz
            )
          `,
        ),
      ),
      "42501",
    );

    const [citaAjena] = await filasMigracion<{ estado: string }>(
      sqlMig()`select estado from public.appointments where id = ${ids.citas.staffA2}::uuid`,
    );
    expect(citaAjena.estado).toBe("confirmada");
    const [clienteA] = await filasMigracion<{ notas: string | null }>(
      sqlMig()`
        select notas from public.customers where id = ${ids.clientes.a}::uuid
      `,
    );
    expect(clienteA.notas).toBe("Nota desde owner A");
  });
});
