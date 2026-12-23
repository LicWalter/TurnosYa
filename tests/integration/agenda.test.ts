import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conUsuario } from "@/lib/db/tenant";
import { calcularRangoAgenda } from "@/features/agenda/fechas";
import { consultarAgenda } from "@/features/agenda/queries";
import {
  cambiarEstadoCitaEnBd,
  listarCitasDeNegocioEnRango,
  type ContextoAgenda,
} from "@/features/agenda/repositorio";
import type { ContextoNegocio } from "@/features/negocio/queries";
import {
  conectarMigracion,
  esperarCodigoError,
  filasMigracion,
} from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const PASSWORD = "ClaveSegura123";

const ids = {
  usuarios: {
    ownerA: randomUUID(),
    staffA: randomUUID(),
    staffA2: randomUUID(),
    ownerB: randomUUID(),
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
  },
  servicios: {
    a: randomUUID(),
    b: randomUUID(),
  },
  clientes: {
    a: randomUUID(),
    b: randomUUID(),
  },
  citas: {
    staffA: randomUUID(),
    staffA2: randomUUID(),
    ownerA: randomUUID(),
    otraFecha: randomUUID(),
    b: randomUUID(),
  },
};

const RANGO_DIA = calcularRangoAgenda("2031-03-10", "dia");
const RANGO_SEMANA = calcularRangoAgenda("2031-03-10", "semana");

if (!RANGO_DIA || !RANGO_SEMANA) {
  throw new Error("Los rangos de prueba de la agenda no son válidos.");
}

const contextoOwnerA: ContextoAgenda = {
  negocioId: ids.negocios.a,
  rol: "owner",
  miembroId: ids.miembros.ownerA,
};
const contextoStaffA: ContextoAgenda = {
  negocioId: ids.negocios.a,
  rol: "staff",
  miembroId: ids.miembros.staffA,
};
const contextoOwnerB: ContextoAgenda = {
  negocioId: ids.negocios.b,
  rol: "owner",
  miembroId: ids.miembros.ownerB,
};

const contextoNegocioOwnerA: ContextoNegocio = {
  miembroId: ids.miembros.ownerA,
  rol: "owner",
  nombreMiembro: "Owner A",
  negocioId: ids.negocios.a,
  nombreNegocio: "Negocio A",
  slug: `agenda-a-${runId}`,
  eliminarDespuesDe: null,
};
const contextoNegocioStaffA: ContextoNegocio = {
  miembroId: ids.miembros.staffA,
  rol: "staff",
  nombreMiembro: "Staff A",
  negocioId: ids.negocios.a,
  nombreNegocio: "Negocio A",
  slug: `agenda-a-${runId}`,
  eliminarDespuesDe: null,
};
const contextoNegocioOwnerB: ContextoNegocio = {
  miembroId: ids.miembros.ownerB,
  rol: "owner",
  nombreMiembro: "Owner B",
  negocioId: ids.negocios.b,
  nombreNegocio: "Negocio B",
  slug: `agenda-b-${runId}`,
  eliminarDespuesDe: null,
};

let sqlMigracion: Sql | undefined;
let listo = false;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
}

async function crearUsuarioAuthConPassword(
  sqlDb: Sql,
  id: string,
  email: string,
  nombre: string,
): Promise<void> {
  await sqlDb.begin(async (tx) => {
    await tx`
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, phone,
        email_confirmed_at, confirmation_sent_at,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        email_change_token_current, reauthentication_token, phone_change, phone_change_token,
        email_change_sent_at, phone_change_sent_at, recovery_sent_at, reauthentication_sent_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        is_super_admin, is_sso_user, is_anonymous, email_change_confirm_status
      )
      values (
        '00000000-0000-0000-0000-000000000000', ${id}::uuid,
        'authenticated', 'authenticated', ${email},
        extensions.crypt(${PASSWORD}, extensions.gen_salt('bf')), null,
        now(), now(),
        '', '', '', '', '', '', '', '',
        now(), now(), now(), now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        ${tx.json({ nombre })}, now(), now(),
        false, false, false, 0
      )
    `;
    await tx`
      insert into auth.identities (
        provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
      )
      values (
        ${id}, ${id}::uuid,
        ${tx.json({
          sub: id,
          email,
          email_verified: true,
          phone_verified: false,
        })},
        'email', null, now(), now()
      )
    `;
  });
}

async function insertarCitaPrueba(datos: {
  memberId?: string;
  customerId?: string;
  serviceId?: string;
  negocioId?: string;
  inicio: string;
  fin: string;
  precioCentavos?: number;
  estado?: string;
  precioFinalCentavos?: number | null;
}): Promise<string> {
  const id = randomUUID();
  await sqlMig()`
    insert into public.appointments (
      id, business_id, customer_id, member_id, service_id,
      servicio_nombre, duracion_min, precio_centavos, precio_final_centavos,
      inicio, fin, estado
    )
    values (
      ${id}::uuid,
      ${datos.negocioId ?? ids.negocios.a}::uuid,
      ${datos.customerId ?? ids.clientes.a}::uuid,
      ${datos.memberId ?? ids.miembros.staffA}::uuid,
      ${datos.serviceId ?? ids.servicios.a}::uuid,
      'Servicio de prueba',
      30,
      ${datos.precioCentavos ?? 5000000},
      ${datos.precioFinalCentavos ?? null},
      ${datos.inicio}::timestamptz,
      ${datos.fin}::timestamptz,
      ${datos.estado ?? "confirmada"}
    )
  `;
  return id;
}

function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

async function esperarHasta(
  condicion: () => boolean,
  mensaje: string,
  tiempoMaximoMs = 8_000,
): Promise<void> {
  const inicio = Date.now();
  while (Date.now() - inicio < tiempoMaximoMs) {
    if (condicion()) {
      return;
    }
    await esperar(100);
  }
  throw new Error(mensaje);
}

beforeAll(async () => {
  sqlMigracion = conectarMigracion();

  await crearUsuarioAuthConPassword(
    sqlMigracion,
    ids.usuarios.ownerA,
    `agenda-owner-a-${runId}@ejemplo.test`,
    "Owner A",
  );
  await crearUsuarioAuthConPassword(
    sqlMigracion,
    ids.usuarios.staffA,
    `agenda-staff-a-${runId}@ejemplo.test`,
    "Staff A",
  );
  await crearUsuarioAuthConPassword(
    sqlMigracion,
    ids.usuarios.staffA2,
    `agenda-staff-a2-${runId}@ejemplo.test`,
    "Staff A2",
  );
  await crearUsuarioAuthConPassword(
    sqlMigracion,
    ids.usuarios.ownerB,
    `agenda-owner-b-${runId}@ejemplo.test`,
    "Owner B",
  );

  await sqlMigracion`
    insert into public.businesses (id, nombre, slug)
    values
      (${ids.negocios.a}::uuid, ${`Agenda A ${runId}`}, ${`agenda-a-${runId}`}),
      (${ids.negocios.b}::uuid, ${`Agenda B ${runId}`}, ${`agenda-b-${runId}`})
  `;
  await sqlMigracion`
    insert into public.subscriptions (business_id, plan, estado)
    values
      (${ids.negocios.a}::uuid, 'gratis', 'prueba'),
      (${ids.negocios.b}::uuid, 'gratis', 'prueba')
  `;
  await sqlMigracion`
    insert into public.members (
      id, business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion
    )
    values
      (${ids.miembros.ownerA}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.ownerA}::uuid, 'owner', 'Owner A', true, true, 'aceptada'),
      (${ids.miembros.staffA}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.staffA}::uuid, 'staff', 'Staff A', true, true, 'aceptada'),
      (${ids.miembros.staffA2}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.staffA2}::uuid, 'staff', 'Staff A2', true, true, 'aceptada'),
      (${ids.miembros.ownerB}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.ownerB}::uuid, 'owner', 'Owner B', true, true, 'aceptada')
  `;
  await sqlMigracion`
    insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
    values
      (${ids.servicios.a}::uuid, ${ids.negocios.a}::uuid, 'Corte A', 30, 5000000, true),
      (${ids.servicios.b}::uuid, ${ids.negocios.b}::uuid, 'Corte B', 30, 5000000, true)
  `;
  await sqlMigracion`
    insert into public.customers (id, business_id, nombre, telefono)
    values
      (${ids.clientes.a}::uuid, ${ids.negocios.a}::uuid, 'Cliente A', '+573001112233'),
      (${ids.clientes.b}::uuid, ${ids.negocios.b}::uuid, 'Cliente B', '+573004445566')
  `;
  await sqlMigracion`
    insert into public.appointments (
      id, business_id, customer_id, member_id, service_id,
      servicio_nombre, duracion_min, precio_centavos, inicio, fin, estado
    )
    values
      (
        ${ids.citas.staffA}::uuid, ${ids.negocios.a}::uuid,
        ${ids.clientes.a}::uuid, ${ids.miembros.staffA}::uuid, ${ids.servicios.a}::uuid,
        'Corte A', 30, 5000000,
        '2031-03-10T15:00:00Z'::timestamptz, '2031-03-10T15:30:00Z'::timestamptz, 'confirmada'
      ),
      (
        ${ids.citas.staffA2}::uuid, ${ids.negocios.a}::uuid,
        ${ids.clientes.a}::uuid, ${ids.miembros.staffA2}::uuid, ${ids.servicios.a}::uuid,
        'Corte A', 30, 5000000,
        '2031-03-10T16:00:00Z'::timestamptz, '2031-03-10T16:30:00Z'::timestamptz, 'confirmada'
      ),
      (
        ${ids.citas.ownerA}::uuid, ${ids.negocios.a}::uuid,
        ${ids.clientes.a}::uuid, ${ids.miembros.ownerA}::uuid, ${ids.servicios.a}::uuid,
        'Corte A', 30, 5000000,
        '2031-03-10T17:00:00Z'::timestamptz, '2031-03-10T17:30:00Z'::timestamptz, 'confirmada'
      ),
      (
        ${ids.citas.otraFecha}::uuid, ${ids.negocios.a}::uuid,
        ${ids.clientes.a}::uuid, ${ids.miembros.staffA}::uuid, ${ids.servicios.a}::uuid,
        'Corte A', 30, 5000000,
        '2031-03-12T15:00:00Z'::timestamptz, '2031-03-12T15:30:00Z'::timestamptz, 'confirmada'
      ),
      (
        ${ids.citas.b}::uuid, ${ids.negocios.b}::uuid,
        ${ids.clientes.b}::uuid, ${ids.miembros.ownerB}::uuid, ${ids.servicios.b}::uuid,
        'Corte B', 30, 5000000,
        '2031-03-10T15:00:00Z'::timestamptz, '2031-03-10T15:30:00Z'::timestamptz, 'confirmada'
      )
  `;

  listo = true;
});

afterAll(async () => {
  if (!sqlMigracion) {
    return;
  }
  const negocios = [ids.negocios.a, ids.negocios.b];
  const usuarios = Object.values(ids.usuarios);
  if (listo) {
    await sqlMigracion`
      delete from public.appointment_tokens
       where business_id = any(${negocios}::uuid[])
    `;
    await sqlMigracion`
      delete from public.reminders
       where business_id = any(${negocios}::uuid[])
    `;
    await sqlMigracion`
      delete from public.appointments
       where business_id = any(${negocios}::uuid[])
    `;
    await sqlMigracion`
      delete from public.member_services
       where business_id = any(${negocios}::uuid[])
    `;
    await sqlMigracion`
      delete from public.working_hours
       where business_id = any(${negocios}::uuid[])
    `;
    await sqlMigracion`
      delete from public.time_off
       where business_id = any(${negocios}::uuid[])
    `;
    await sqlMigracion`
      delete from public.customers
       where business_id = any(${negocios}::uuid[])
    `;
    await sqlMigracion`
      delete from public.services
       where business_id = any(${negocios}::uuid[])
    `;
    await sqlMigracion`
      delete from public.subscriptions
       where business_id = any(${negocios}::uuid[])
    `;
    await sqlMigracion`
      delete from public.members
       where business_id = any(${negocios}::uuid[])
    `;
    await sqlMigracion`
      delete from public.businesses
       where id = any(${negocios}::uuid[])
    `;
  }
  await sqlMigracion`
    delete from auth.users where id = any(${usuarios}::uuid[])
  `;
  await sqlMigracion.end();
  sqlMigracion = undefined;
});

describe("migración 0016: publicación Realtime y transiciones", () => {
  it("appointments está en la publicación supabase_realtime", async () => {
    const publicacion = await filasMigracion<{ pubname: string }>(
      sqlMig()`
        select pubname from pg_catalog.pg_publication
         where pubname = 'supabase_realtime'
      `,
    );
    expect(publicacion).toHaveLength(1);
    const tablas = await filasMigracion<{
      schemaname: string;
      tablename: string;
    }>(
      sqlMig()`
        select schemaname, tablename
          from pg_catalog.pg_publication_tables
         where pubname = 'supabase_realtime'
           and schemaname = 'public'
           and tablename = 'appointments'
      `,
    );
    expect(tablas).toEqual([
      { schemaname: "public", tablename: "appointments" },
    ]);
  });

  it("la base de datos rechaza transiciones inválidas y precios finales incoherentes", async () => {
    const cita = await insertarCitaPrueba({
      inicio: "2031-04-08T15:00:00Z",
      fin: "2031-04-08T15:30:00Z",
      precioCentavos: 5000000,
    });

    // Una cita confirmada no puede tener precio final.
    await esperarCodigoError(
      sqlMig()`
        update public.appointments
           set precio_final_centavos = 4500000
         where id = ${cita}::uuid
      `,
      "23514",
    );

    // Al atender sin precio explícito, el trigger propone el precio del snapshot.
    const [atendida] = await filasMigracion<{
      estado: string;
      precio_final_centavos: number;
    }>(
      sqlMig()`
        update public.appointments
           set estado = 'atendida'
         where id = ${cita}::uuid
        returning estado, precio_final_centavos
      `,
    );
    expect(atendida).toEqual({
      estado: "atendida",
      precio_final_centavos: 5000000,
    });

    // Una cita cerrada no puede cambiar a otro estado.
    await esperarCodigoError(
      sqlMig()`
        update public.appointments
           set estado = 'cancelada', precio_final_centavos = null
         where id = ${cita}::uuid
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        update public.appointments
           set estado = 'no_asistio', precio_final_centavos = null
         where id = ${cita}::uuid
      `,
      "23514",
    );

    // Un estado fuera de la lista permitida también se rechaza.
    const citaCancelada = await insertarCitaPrueba({
      inicio: "2031-04-08T16:00:00Z",
      fin: "2031-04-08T16:30:00Z",
    });
    await sqlMig()`
      update public.appointments
         set estado = 'cancelada'
       where id = ${citaCancelada}::uuid
    `;
    await esperarCodigoError(
      sqlMig()`
        update public.appointments
           set estado = 'confirmada'
         where id = ${citaCancelada}::uuid
      `,
      "23514",
    );
    const citaAbierta = await insertarCitaPrueba({
      inicio: "2031-04-08T17:00:00Z",
      fin: "2031-04-08T17:30:00Z",
    });
    await esperarCodigoError(
      sqlMig()`
        update public.appointments
           set estado = 'pendiente'
         where id = ${citaAbierta}::uuid
      `,
      "23514",
    );

    // Cerrar una cita confirmada como no_asistio no deja precio final.
    const [noAsistio] = await filasMigracion<{
      estado: string;
      precio_final_centavos: number | null;
    }>(
      sqlMig()`
        update public.appointments
           set estado = 'no_asistio'
         where id = ${citaAbierta}::uuid
        returning estado, precio_final_centavos
      `,
    );
    expect(noAsistio).toEqual({
      estado: "no_asistio",
      precio_final_centavos: null,
    });
  });
});

describe("consulta de la agenda con RLS", () => {
  it("el owner A ve las citas de su negocio en el día con datos de contacto del cliente", async () => {
    const agenda = await consultarAgenda(
      ids.usuarios.ownerA,
      contextoNegocioOwnerA,
      "2031-03-10",
      "dia",
    );
    expect(agenda.inicio).toBe("2031-03-10T05:00:00.000Z");
    expect(agenda.fin).toBe("2031-03-11T05:00:00.000Z");
    expect(agenda.dias).toEqual(["2031-03-10"]);
    expect(agenda.citas.map((cita) => cita.id)).toEqual([
      ids.citas.staffA,
      ids.citas.staffA2,
      ids.citas.ownerA,
    ]);
    expect(agenda.citas[0]).toMatchObject({
      estado: "confirmada",
      servicioNombre: "Corte A",
      profesionalNombre: "Staff A",
      clienteNombre: "Cliente A",
      clienteTelefono: "+573001112233",
      precioCentavos: 5000000,
      precioFinalCentavos: null,
    });
  });

  it("la vista semanal incluye la semana completa de lunes a domingo", async () => {
    const agenda = await consultarAgenda(
      ids.usuarios.ownerA,
      contextoNegocioOwnerA,
      "2031-03-10",
      "semana",
    );
    expect(agenda.dias).toHaveLength(7);
    expect(agenda.dias[0]).toBe("2031-03-10");
    expect(agenda.dias[6]).toBe("2031-03-16");
    expect(agenda.inicio).toBe("2031-03-10T05:00:00.000Z");
    expect(agenda.fin).toBe("2031-03-17T05:00:00.000Z");
    expect(agenda.citas.map((cita) => cita.id)).toEqual([
      ids.citas.staffA,
      ids.citas.staffA2,
      ids.citas.ownerA,
      ids.citas.otraFecha,
    ]);
  });

  it("el staff solo ve sus propias citas y nunca recibe datos del cliente", async () => {
    const agenda = await consultarAgenda(
      ids.usuarios.staffA,
      contextoNegocioStaffA,
      "2031-03-10",
      "semana",
    );
    expect(agenda.citas.map((cita) => cita.id)).toEqual([
      ids.citas.staffA,
      ids.citas.otraFecha,
    ]);
    for (const cita of agenda.citas) {
      expect(cita.memberId).toBe(ids.miembros.staffA);
      expect(cita.clienteNombre).toBeNull();
      expect(cita.clienteTelefono).toBeNull();
    }

    // Aunque el repositorio reciba un contexto manipulado de staff, la RLS
    // sigue limitando las filas visibles.
    const filas = await conUsuario(ids.usuarios.staffA, (db) =>
      listarCitasDeNegocioEnRango(
        db,
        contextoOwnerA,
        new Date(RANGO_DIA.inicio),
        new Date(RANGO_DIA.fin),
      ),
    );
    expect(filas.map((cita) => cita.id)).toEqual([ids.citas.staffA]);
  });

  it("el owner B no ve ninguna cita del negocio A", async () => {
    const agenda = await consultarAgenda(
      ids.usuarios.ownerB,
      contextoNegocioOwnerB,
      "2031-03-10",
      "dia",
    );
    expect(agenda.citas.map((cita) => cita.id)).toEqual([ids.citas.b]);

    const filas = await conUsuario(ids.usuarios.ownerB, (db) =>
      listarCitasDeNegocioEnRango(
        db,
        contextoOwnerA,
        new Date(RANGO_DIA.inicio),
        new Date(RANGO_DIA.fin),
      ),
    );
    expect(filas).toEqual([]);
  });

  it("respeta los límites del día local de Bogotá (UTC-5)", async () => {
    const antes = await insertarCitaPrueba({
      inicio: "2031-05-10T04:48:00Z",
      fin: "2031-05-10T04:58:00Z",
    });
    const dentro = await insertarCitaPrueba({
      inicio: "2031-05-10T05:00:00Z",
      fin: "2031-05-10T05:10:00Z",
    });
    const despues = await insertarCitaPrueba({
      inicio: "2031-05-11T05:00:00Z",
      fin: "2031-05-11T05:10:00Z",
    });

    const agenda = await consultarAgenda(
      ids.usuarios.ownerA,
      contextoNegocioOwnerA,
      "2031-05-10",
      "dia",
    );
    expect(agenda.citas.map((cita) => cita.id)).toEqual([dentro]);
    expect(agenda.citas.map((cita) => cita.id)).not.toContain(antes);
    expect(agenda.citas.map((cita) => cita.id)).not.toContain(despues);
  });
});

describe("cambio de estado de citas", () => {
  it("el owner marca atendida una cita y se propone el precio del snapshot", async () => {
    const citaId = await insertarCitaPrueba({
      inicio: "2031-04-01T15:00:00Z",
      fin: "2031-04-01T15:30:00Z",
      precioCentavos: 5000000,
    });

    const resultado = await conUsuario(ids.usuarios.ownerA, (db) =>
      cambiarEstadoCitaEnBd(db, contextoOwnerA, {
        id: citaId,
        estado: "atendida",
      }),
    );
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) {
      return;
    }
    expect(resultado.cita.estado).toBe("atendida");
    expect(resultado.cita.precioFinalCentavos).toBe(5000000);
    expect(resultado.cita.clienteNombre).toBe("Cliente A");

    const [fila] = await filasMigracion<{
      estado: string;
      precio_final_centavos: number | null;
    }>(
      sqlMig()`
        select estado, precio_final_centavos
          from public.appointments
         where id = ${citaId}::uuid
      `,
    );
    expect(fila).toEqual({
      estado: "atendida",
      precio_final_centavos: 5000000,
    });
  });

  it("permite ajustar el precio final en pesos colombianos y guardarlo en centavos", async () => {
    const citaId = await insertarCitaPrueba({
      inicio: "2031-04-02T15:00:00Z",
      fin: "2031-04-02T15:30:00Z",
      precioCentavos: 5000000,
    });

    const resultado = await conUsuario(ids.usuarios.ownerA, (db) =>
      cambiarEstadoCitaEnBd(db, contextoOwnerA, {
        id: citaId,
        estado: "atendida",
        precioFinalCop: 45000,
      }),
    );
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) {
      return;
    }
    expect(resultado.cita.estado).toBe("atendida");
    expect(resultado.cita.precioFinalCentavos).toBe(4500000);

    // Repetir el mismo estado en una cita atendida permite corregir el precio.
    const correccion = await conUsuario(ids.usuarios.ownerA, (db) =>
      cambiarEstadoCitaEnBd(db, contextoOwnerA, {
        id: citaId,
        estado: "atendida",
        precioFinalCop: 47000,
      }),
    );
    expect(correccion.ok).toBe(true);
    if (!correccion.ok) {
      return;
    }
    expect(correccion.cita.precioFinalCentavos).toBe(4700000);
  });

  it("el staff atiende solo sus citas y no puede cambiar las de otro profesional", async () => {
    const propia = await insertarCitaPrueba({
      memberId: ids.miembros.staffA,
      inicio: "2031-04-03T15:00:00Z",
      fin: "2031-04-03T15:30:00Z",
    });
    const ajena = await insertarCitaPrueba({
      memberId: ids.miembros.staffA2,
      inicio: "2031-04-03T15:00:00Z",
      fin: "2031-04-03T15:30:00Z",
    });
    const delOwner = await insertarCitaPrueba({
      memberId: ids.miembros.ownerA,
      inicio: "2031-04-03T15:00:00Z",
      fin: "2031-04-03T15:30:00Z",
    });

    const resultadoPropia = await conUsuario(ids.usuarios.staffA, (db) =>
      cambiarEstadoCitaEnBd(db, contextoStaffA, {
        id: propia,
        estado: "atendida",
        precioFinalCop: 50000,
      }),
    );
    expect(resultadoPropia.ok).toBe(true);
    if (resultadoPropia.ok) {
      expect(resultadoPropia.cita.estado).toBe("atendida");
      expect(resultadoPropia.cita.precioFinalCentavos).toBe(5000000);
      expect(resultadoPropia.cita.clienteNombre).toBeNull();
      expect(resultadoPropia.cita.clienteTelefono).toBeNull();
    }

    for (const citaId of [ajena, delOwner]) {
      const resultado = await conUsuario(ids.usuarios.staffA, (db) =>
        cambiarEstadoCitaEnBd(db, contextoStaffA, {
          id: citaId,
          estado: "cancelada",
        }),
      );
      expect(resultado).toEqual({ ok: false, motivo: "no_encontrada" });
    }

    const filas = await filasMigracion<{ id: string; estado: string }>(
      sqlMig()`
        select id, estado
          from public.appointments
         where id in (${ajena}::uuid, ${delOwner}::uuid)
         order by inicio, id
      `,
    );
    expect(filas.every((fila) => fila.estado === "confirmada")).toBe(true);

    // El owner sí puede cambiar la cita de cualquier profesional del negocio.
    const resultadoOwner = await conUsuario(ids.usuarios.ownerA, (db) =>
      cambiarEstadoCitaEnBd(db, contextoOwnerA, {
        id: ajena,
        estado: "no_asistio",
      }),
    );
    expect(resultadoOwner.ok).toBe(true);
  });

  it("el owner de otro negocio no puede cambiar citas ajenas", async () => {
    const citaA = await insertarCitaPrueba({
      inicio: "2031-04-05T15:00:00Z",
      fin: "2031-04-05T15:30:00Z",
    });
    const resultado = await conUsuario(ids.usuarios.ownerB, (db) =>
      cambiarEstadoCitaEnBd(db, contextoOwnerB, {
        id: citaA,
        estado: "cancelada",
      }),
    );
    expect(resultado).toEqual({ ok: false, motivo: "no_encontrada" });

    const [fila] = await filasMigracion<{ estado: string }>(
      sqlMig()`select estado from public.appointments where id = ${citaA}::uuid`,
    );
    expect(fila.estado).toBe("confirmada");
  });

  it("rechaza en el servidor las transiciones inválidas de una cita cerrada", async () => {
    const citaId = await insertarCitaPrueba({
      inicio: "2031-04-06T15:00:00Z",
      fin: "2031-04-06T15:30:00Z",
    });

    const atendida = await conUsuario(ids.usuarios.ownerA, (db) =>
      cambiarEstadoCitaEnBd(db, contextoOwnerA, {
        id: citaId,
        estado: "atendida",
      }),
    );
    expect(atendida.ok).toBe(true);

    for (const estado of ["cancelada", "no_asistio"] as const) {
      const resultado = await conUsuario(ids.usuarios.ownerA, (db) =>
        cambiarEstadoCitaEnBd(db, contextoOwnerA, { id: citaId, estado }),
      );
      expect(resultado).toEqual({
        ok: false,
        motivo: "transicion_invalida",
      });
    }

    const cancelada = await conUsuario(ids.usuarios.ownerA, (db) =>
      cambiarEstadoCitaEnBd(db, contextoOwnerA, {
        id: citaId,
        estado: "atendida",
        precioFinalCop: 12345,
      }),
    );
    expect(cancelada.ok).toBe(true);

    const citaCancelada = await insertarCitaPrueba({
      inicio: "2031-04-07T15:00:00Z",
      fin: "2031-04-07T15:30:00Z",
    });
    const cancelar = await conUsuario(ids.usuarios.ownerA, (db) =>
      cambiarEstadoCitaEnBd(db, contextoOwnerA, {
        id: citaCancelada,
        estado: "cancelada",
      }),
    );
    expect(cancelar.ok).toBe(true);

    for (const estado of ["atendida", "no_asistio", "confirmada"] as const) {
      const resultado = await conUsuario(ids.usuarios.ownerA, (db) =>
        cambiarEstadoCitaEnBd(db, contextoOwnerA, {
          id: citaCancelada,
          estado,
        }),
      );
      expect(resultado).toEqual({
        ok: false,
        motivo: "transicion_invalida",
      });
    }
    const [fila] = await filasMigracion<{
      estado: string;
      precio_final_centavos: number | null;
    }>(
      sqlMig()`
        select estado, precio_final_centavos
          from public.appointments
         where id = ${citaCancelada}::uuid
      `,
    );
    expect(fila).toEqual({ estado: "cancelada", precio_final_centavos: null });
  });
});

describe("Realtime con RLS sobre appointments", () => {
  interface EventoRealtime {
    id: string;
    member_id: string;
    business_id: string;
    estado: string;
  }

  async function iniciarCliente(
    email: string,
  ): Promise<{ cliente: SupabaseClient; token: string }> {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
      throw new Error(
        "Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY para la prueba de Realtime.",
      );
    }
    const cliente = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await cliente.auth.signInWithPassword({
      email,
      password: PASSWORD,
    });
    if (error || !data.session) {
      throw new Error(
        `No se pudo iniciar sesión para Realtime: ${error?.message}`,
      );
    }
    await cliente.realtime.setAuth(data.session.access_token);
    return { cliente, token: data.session.access_token };
  }

  async function suscribir(
    cliente: SupabaseClient,
    filtro?: string,
  ): Promise<{ eventos: EventoRealtime[]; cerrar: () => Promise<void> }> {
    const eventos: EventoRealtime[] = [];
    const canal = cliente.channel(`agenda-test-${randomUUID()}`).on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "appointments",
        ...(filtro ? { filter: filtro } : {}),
      },
      (payload) => {
        const nuevo = payload.new as Partial<EventoRealtime>;
        if (nuevo.id && nuevo.member_id && nuevo.business_id && nuevo.estado) {
          eventos.push({
            id: nuevo.id,
            member_id: nuevo.member_id,
            business_id: nuevo.business_id,
            estado: nuevo.estado,
          });
        }
      },
    );
    await new Promise<void>((resolver, rechazar) => {
      const tiempo = setTimeout(() => {
        rechazar(
          new Error("Tiempo de espera agotado al suscribirse a Realtime."),
        );
      }, 10_000);
      canal.subscribe((estado) => {
        if (estado === "SUBSCRIBED") {
          clearTimeout(tiempo);
          resolver();
        } else if (estado === "CHANNEL_ERROR" || estado === "TIMED_OUT") {
          clearTimeout(tiempo);
          rechazar(new Error(`Realtime devolvió el estado ${estado}.`));
        }
      });
    });
    return {
      eventos,
      cerrar: async () => {
        await cliente.removeChannel(canal);
      },
    };
  }

  it("solo entrega eventos al negocio dueño y al staff con RLS; no hay fugas entre negocios ni profesionales", async () => {
    const citaStaffA = await insertarCitaPrueba({
      memberId: ids.miembros.staffA,
      inicio: "2031-06-01T15:00:00Z",
      fin: "2031-06-01T15:30:00Z",
    });
    const citaStaffA2 = await insertarCitaPrueba({
      memberId: ids.miembros.staffA2,
      inicio: "2031-06-01T15:00:00Z",
      fin: "2031-06-01T15:30:00Z",
    });

    const ownerA = await iniciarCliente(`agenda-owner-a-${runId}@ejemplo.test`);
    const ownerB = await iniciarCliente(`agenda-owner-b-${runId}@ejemplo.test`);
    const staffA = await iniciarCliente(`agenda-staff-a-${runId}@ejemplo.test`);

    try {
      // El owner A y el staff A se suscriben a su negocio. El owner B intenta
      // de forma maliciosa escuchar el negocio A y también todos los eventos:
      // la RLS debe impedir que reciba datos ajenos.
      const subOwnerA = await suscribir(
        ownerA.cliente,
        `business_id=eq.${ids.negocios.a}`,
      );
      const subOwnerBAjeno = await suscribir(
        ownerB.cliente,
        `business_id=eq.${ids.negocios.a}`,
      );
      const subOwnerBTodos = await suscribir(ownerB.cliente);
      const subStaffA = await suscribir(
        staffA.cliente,
        `business_id=eq.${ids.negocios.a}`,
      );

      const limpiar = async () => {
        await Promise.all([
          subOwnerA.cerrar(),
          subOwnerBAjeno.cerrar(),
          subOwnerBTodos.cerrar(),
          subStaffA.cerrar(),
        ]);
        ownerA.cliente.realtime.disconnect();
        ownerB.cliente.realtime.disconnect();
        staffA.cliente.realtime.disconnect();
      };

      try {
        // Cambio en la cita propia del staff A.
        await sqlMig()`
          update public.appointments
             set estado = 'atendida'
           where id = ${citaStaffA}::uuid
        `;
        await esperarHasta(
          () =>
            subOwnerA.eventos.some((evento) => evento.id === citaStaffA) &&
            subStaffA.eventos.some((evento) => evento.id === citaStaffA),
          "El owner A y el staff A debían recibir el evento de la cita propia.",
        );
        await esperar(600);
        expect(
          subOwnerA.eventos.filter((evento) => evento.id === citaStaffA),
        ).toHaveLength(1);
        expect(
          subStaffA.eventos.filter((evento) => evento.id === citaStaffA),
        ).toHaveLength(1);
        expect(subOwnerBAjeno.eventos).toEqual([]);
        expect(subOwnerBTodos.eventos).toEqual([]);

        // Cambio en la cita de otro profesional: el staff A no debe enterarse.
        await sqlMig()`
          update public.appointments
             set estado = 'no_asistio'
           where id = ${citaStaffA2}::uuid
        `;
        await esperarHasta(
          () => subOwnerA.eventos.some((evento) => evento.id === citaStaffA2),
          "El owner A debía recibir el evento de la cita del otro profesional.",
        );
        await esperar(800);
        expect(
          subStaffA.eventos.some((evento) => evento.id === citaStaffA2),
        ).toBe(false);
        expect(subOwnerBAjeno.eventos).toEqual([]);
        expect(subOwnerBTodos.eventos).toEqual([]);
        expect(
          subOwnerA.eventos.every(
            (evento) => evento.business_id === ids.negocios.a,
          ),
        ).toBe(true);
      } finally {
        await limpiar();
      }
    } finally {
      await Promise.all([
        ownerA.cliente.auth.signOut({ scope: "local" }),
        ownerB.cliente.auth.signOut({ scope: "local" }),
        staffA.cliente.auth.signOut({ scope: "local" }),
      ]);
    }
  }, 30_000);
});
