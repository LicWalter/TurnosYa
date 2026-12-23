import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  conectarMigracion,
  crearUsuarioAuth,
  esperarCodigoError,
  filasMigracion,
  hashToken,
  telefonoColombiano,
} from "./soporte";
import type { Sql } from "postgres";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

const ids = {
  usuarios: {
    ownerA: randomUUID(),
    ownerB: randomUUID(),
  },
  negocios: {
    a: randomUUID(),
    b: randomUUID(),
  },
  miembros: {
    a1: randomUUID(),
    a2: randomUUID(),
    b1: randomUUID(),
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
};

const datos = {
  slugA: `dominio-a-${runId}`,
  slugB: `dominio-b-${runId}`,
  telefonoA: telefonoColombiano(),
  telefonoB: telefonoColombiano(),
};

let sqlMigracion: Sql | undefined;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
}

interface DatosCita {
  id?: string;
  businessId?: string;
  customerId?: string;
  memberId?: string;
  serviceId?: string;
  inicio?: string;
  fin?: string;
  estado?: string;
  origen?: string;
  idempotencyKey?: string | null;
}

async function insertarCita(datosCita: DatosCita = {}): Promise<string> {
  const id = datosCita.id ?? randomUUID();
  await sqlMig()`
    insert into public.appointments (
      id, business_id, customer_id, member_id, service_id,
      servicio_nombre, duracion_min, precio_centavos,
      inicio, fin, estado, origen, idempotency_key
    )
    values (
      ${id}::uuid,
      ${datosCita.businessId ?? ids.negocios.a}::uuid,
      ${datosCita.customerId ?? ids.clientes.a}::uuid,
      ${datosCita.memberId ?? ids.miembros.a1}::uuid,
      ${datosCita.serviceId ?? ids.servicios.a1}::uuid,
      'Corte de prueba',
      30,
      5000000,
      ${datosCita.inicio ?? "2030-04-01T10:00:00Z"}::timestamptz,
      ${datosCita.fin ?? "2030-04-01T10:30:00Z"}::timestamptz,
      ${datosCita.estado ?? "confirmada"},
      ${datosCita.origen ?? "publico"},
      ${datosCita.idempotencyKey ?? null}
    )
  `;
  return id;
}

beforeAll(async () => {
  sqlMigracion = conectarMigracion();

  await crearUsuarioAuth(
    sqlMig(),
    ids.usuarios.ownerA,
    `dominio-owner-a-${runId}@ejemplo.test`,
  );
  await crearUsuarioAuth(
    sqlMig(),
    ids.usuarios.ownerB,
    `dominio-owner-b-${runId}@ejemplo.test`,
  );

  await sqlMig()`
    insert into public.businesses (id, nombre, slug)
    values
      (${ids.negocios.a}::uuid, ${`Negocio dominio A ${runId}`}, ${datos.slugA}),
      (${ids.negocios.b}::uuid, ${`Negocio dominio B ${runId}`}, ${datos.slugB})
  `;

  await sqlMig()`
    insert into public.members (id, business_id, user_id, rol, nombre)
    values
      (${ids.miembros.a1}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.ownerA}::uuid, 'owner', 'Owner A'),
      (${ids.miembros.a2}::uuid, ${ids.negocios.a}::uuid, null, 'staff', 'Staff A'),
      (${ids.miembros.b1}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.ownerB}::uuid, 'owner', 'Owner B')
  `;

  await sqlMig()`
    insert into public.services (id, business_id, nombre, duracion_min, precio_centavos)
    values
      (${ids.servicios.a1}::uuid, ${ids.negocios.a}::uuid, 'Corte A1', 30, 5000000),
      (${ids.servicios.a2}::uuid, ${ids.negocios.a}::uuid, 'Corte A2', 45, 7000000),
      (${ids.servicios.b1}::uuid, ${ids.negocios.b}::uuid, 'Corte B1', 30, 6000000)
  `;

  await sqlMig()`
    insert into public.member_services (business_id, member_id, service_id)
    values
      (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, ${ids.servicios.a1}::uuid),
      (${ids.negocios.a}::uuid, ${ids.miembros.a2}::uuid, ${ids.servicios.a1}::uuid),
      (${ids.negocios.b}::uuid, ${ids.miembros.b1}::uuid, ${ids.servicios.b1}::uuid)
  `;

  await sqlMig()`
    insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
    values
      (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, 1, '09:00', '12:00'),
      (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, 1, '14:00', '18:00'),
      (${ids.negocios.a}::uuid, ${ids.miembros.a2}::uuid, 1, '09:00', '12:00'),
      (${ids.negocios.b}::uuid, ${ids.miembros.b1}::uuid, 1, '09:00', '12:00')
  `;

  await sqlMig()`
    insert into public.time_off (business_id, member_id, inicio, fin, motivo)
    values (
      ${ids.negocios.a}::uuid,
      ${ids.miembros.a1}::uuid,
      '2030-05-01T12:00:00Z'::timestamptz,
      '2030-05-01T13:00:00Z'::timestamptz,
      'Almuerzo'
    )
  `;

  await sqlMig()`
    insert into public.customers (id, business_id, nombre, telefono)
    values
      (${ids.clientes.a}::uuid, ${ids.negocios.a}::uuid, 'Cliente A', ${datos.telefonoA}),
      (${ids.clientes.b}::uuid, ${ids.negocios.b}::uuid, 'Cliente B', ${datos.telefonoB})
  `;
});

afterAll(async () => {
  if (!sqlMigracion) {
    return;
  }
  try {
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
      where proveedor like ${`dominio-${runId}%`}
    `;
    await sqlMig()`
      delete from public.businesses
      where id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
    `;
    await sqlMig()`
      delete from auth.users
      where id in (${ids.usuarios.ownerA}::uuid, ${ids.usuarios.ownerB}::uuid)
    `;
  } finally {
    await sqlMigracion.end();
    sqlMigracion = undefined;
  }
});

describe("modelo de dominio: valores, checks y snapshots", () => {
  it("la cita nace confirmada, con origen público y precio final nulo", async () => {
    const id = await insertarCita({
      inicio: "2030-04-01T10:00:00Z",
      fin: "2030-04-01T10:30:00Z",
    });
    const [cita] = await filasMigracion<{
      estado: string;
      origen: string;
      precio_final_centavos: number | null;
      precio_centavos: number;
    }>(
      sqlMig()`
        select estado, origen, precio_final_centavos, precio_centavos
        from public.appointments
        where id = ${id}::uuid
      `,
    );
    expect(cita).toEqual({
      estado: "confirmada",
      origen: "publico",
      precio_final_centavos: null,
      precio_centavos: 5000000,
    });

    await esperarCodigoError(
      sqlMig()`
        insert into public.appointments (
          business_id, customer_id, member_id, service_id,
          servicio_nombre, duracion_min, precio_centavos,
          inicio, fin, estado
        )
        values (
          ${ids.negocios.a}::uuid, ${ids.clientes.a}::uuid,
          ${ids.miembros.a1}::uuid, ${ids.servicios.a1}::uuid,
          'Corte', 30, 5000000,
          '2030-04-01T11:00:00Z'::timestamptz,
          '2030-04-01T11:30:00Z'::timestamptz,
          'pendiente'
        )
      `,
      "23514",
    );
  });

  it("el snapshot de la cita no cambia si luego se edita el servicio", async () => {
    const id = await insertarCita({
      inicio: "2030-04-01T12:00:00Z",
      fin: "2030-04-01T12:30:00Z",
    });
    await sqlMig()`
      update public.services
      set nombre = 'Corte A1 editado', duracion_min = 60, precio_centavos = 9900000
      where id = ${ids.servicios.a1}::uuid
    `;
    const [cita] = await filasMigracion<{
      servicio_nombre: string;
      duracion_min: number;
      precio_centavos: number;
    }>(
      sqlMig()`
        select servicio_nombre, duracion_min, precio_centavos
        from public.appointments
        where id = ${id}::uuid
      `,
    );
    expect(cita).toEqual({
      servicio_nombre: "Corte de prueba",
      duracion_min: 30,
      precio_centavos: 5000000,
    });
    await sqlMig()`
      update public.services
      set nombre = 'Corte A1', duracion_min = 30, precio_centavos = 5000000
      where id = ${ids.servicios.a1}::uuid
    `;
  });

  it("rechaza rangos, precios, duraciones y orígenes inválidos", async () => {
    await esperarCodigoError(
      insertarCita({
        inicio: "2030-04-01T13:00:00Z",
        fin: "2030-04-01T13:00:00Z",
      }),
      "23514",
    );
    await esperarCodigoError(
      insertarCita({
        inicio: "2030-04-01T13:00:00Z",
        fin: "2030-04-01T12:00:00Z",
      }),
      "23514",
    );
    await esperarCodigoError(
      insertarCita({
        inicio: "2030-04-01T14:00:00Z",
        fin: "2030-04-01T14:30:00Z",
        origen: "telefono",
      }),
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.services (business_id, nombre, duracion_min, precio_centavos)
        values (${ids.negocios.a}::uuid, 'Servicio inválido', 0, 100)
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.services (business_id, nombre, duracion_min, precio_centavos)
        values (${ids.negocios.a}::uuid, 'Servicio inválido', 30, -1)
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.services (business_id, nombre, duracion_min, precio_centavos)
        values (${ids.negocios.a}::uuid, '   ', 30, 100)
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.time_off (business_id, member_id, inicio, fin)
        values (
          ${ids.negocios.a}::uuid,
          ${ids.miembros.a1}::uuid,
          '2030-05-02T12:00:00Z'::timestamptz,
          '2030-05-02T11:00:00Z'::timestamptz
        )
      `,
      "23514",
    );
  });
});

describe("restricción de exclusión de citas", () => {
  it("rechaza solapamientos del mismo profesional y permite adyacentes, otro profesional y canceladas", async () => {
    const citaActiva = await insertarCita({
      inicio: "2030-04-02T10:00:00Z",
      fin: "2030-04-02T11:00:00Z",
    });

    await esperarCodigoError(
      insertarCita({
        inicio: "2030-04-02T10:30:00Z",
        fin: "2030-04-02T11:30:00Z",
      }),
      "23P01",
    );
    await esperarCodigoError(
      insertarCita({
        inicio: "2030-04-02T10:00:00Z",
        fin: "2030-04-02T11:00:00Z",
      }),
      "23P01",
    );

    // Rangos adyacentes [inicio, fin) no se solapan.
    await insertarCita({
      inicio: "2030-04-02T11:00:00Z",
      fin: "2030-04-02T11:30:00Z",
    });
    await insertarCita({
      inicio: "2030-04-02T09:30:00Z",
      fin: "2030-04-02T10:00:00Z",
    });

    // Otro profesional puede tener una cita en el mismo rango.
    await insertarCita({
      memberId: ids.miembros.a2,
      inicio: "2030-04-02T10:00:00Z",
      fin: "2030-04-02T11:00:00Z",
    });

    // Una cita cancelada queda fuera de la exclusión; reabrirla está prohibido
    // por la regla de transiciones (Fase 11): una cita cerrada no cambia.
    const citaCancelada = await insertarCita({
      inicio: "2030-04-02T10:15:00Z",
      fin: "2030-04-02T11:15:00Z",
      estado: "cancelada",
    });
    await esperarCodigoError(
      sqlMig()`
        update public.appointments
        set estado = 'confirmada'
        where id = ${citaCancelada}::uuid
      `,
      "23514",
    );

    // Cancelar la cita activa libera el rango.
    await sqlMig()`
      update public.appointments
      set estado = 'cancelada'
      where id = ${citaActiva}::uuid
    `;
    await insertarCita({
      inicio: "2030-04-02T10:15:00Z",
      fin: "2030-04-02T10:45:00Z",
    });
  });

  it("permite reprogramar una cita a un rango libre dentro del mismo negocio", async () => {
    const cita = await insertarCita({
      inicio: "2030-04-02T15:00:00Z",
      fin: "2030-04-02T15:30:00Z",
    });
    await sqlMig()`
      update public.appointments
      set inicio = '2030-04-02T16:00:00Z'::timestamptz,
          fin = '2030-04-02T16:30:00Z'::timestamptz
      where id = ${cita}::uuid
    `;
    const [actualizada] = await filasMigracion<{
      inicio: Date | string;
      fin: Date | string;
    }>(
      sqlMig()`
        select inicio, fin from public.appointments where id = ${cita}::uuid
      `,
    );
    expect(new Date(actualizada.inicio).toISOString()).toBe(
      "2030-04-02T16:00:00.000Z",
    );
    expect(new Date(actualizada.fin).toISOString()).toBe(
      "2030-04-02T16:30:00.000Z",
    );
  });
});

describe("restricción de exclusión de horarios de atención", () => {
  it("rechaza tramos solapados del mismo profesional y día, y permite adyacentes, otros días y otros profesionales", async () => {
    await sqlMig()`
      insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
      values (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, 2, '09:00', '12:00')
    `;
    await esperarCodigoError(
      sqlMig()`
        insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
        values (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, 2, '11:00', '13:00')
      `,
      "23P01",
    );
    await sqlMig()`
      insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
      values (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, 2, '12:00', '15:00')
    `;
    await sqlMig()`
      insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
      values (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, 3, '09:00', '12:00')
    `;
    await sqlMig()`
      insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
      values (${ids.negocios.a}::uuid, ${ids.miembros.a2}::uuid, 2, '09:00', '12:00')
    `;
    await esperarCodigoError(
      sqlMig()`
        insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
        values (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, 7, '09:00', '10:00')
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
        values (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, 4, '10:00', '10:00')
      `,
      "23514",
    );
  });
});

describe("claves foráneas compuestas: sin referencias cruzadas entre negocios", () => {
  it("rechaza citas que referencian servicio, cliente o profesional de otro negocio", async () => {
    await esperarCodigoError(
      insertarCita({
        businessId: ids.negocios.a,
        serviceId: ids.servicios.b1,
        inicio: "2030-04-03T10:00:00Z",
        fin: "2030-04-03T10:30:00Z",
      }),
      "23503",
    );
    await esperarCodigoError(
      insertarCita({
        businessId: ids.negocios.a,
        customerId: ids.clientes.b,
        inicio: "2030-04-03T10:00:00Z",
        fin: "2030-04-03T10:30:00Z",
      }),
      "23503",
    );
    await esperarCodigoError(
      insertarCita({
        businessId: ids.negocios.a,
        memberId: ids.miembros.b1,
        inicio: "2030-04-03T10:00:00Z",
        fin: "2030-04-03T10:30:00Z",
      }),
      "23503",
    );
    // La cita válida equivalente sí se inserta.
    await insertarCita({
      inicio: "2030-04-03T10:00:00Z",
      fin: "2030-04-03T10:30:00Z",
    });
  });

  it("rechaza asignaciones, horarios y bloqueos que mezclan negocios", async () => {
    await esperarCodigoError(
      sqlMig()`
        insert into public.member_services (business_id, member_id, service_id)
        values (
          ${ids.negocios.a}::uuid,
          ${ids.miembros.a1}::uuid,
          ${ids.servicios.b1}::uuid
        )
      `,
      "23503",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.member_services (business_id, member_id, service_id)
        values (
          ${ids.negocios.b}::uuid,
          ${ids.miembros.a1}::uuid,
          ${ids.servicios.b1}::uuid
        )
      `,
      "23503",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
        values (${ids.negocios.a}::uuid, ${ids.miembros.b1}::uuid, 4, '09:00', '10:00')
      `,
      "23503",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.time_off (business_id, member_id, inicio, fin)
        values (
          ${ids.negocios.a}::uuid,
          ${ids.miembros.b1}::uuid,
          '2030-05-03T12:00:00Z'::timestamptz,
          '2030-05-03T13:00:00Z'::timestamptz
        )
      `,
      "23503",
    );
  });

  it("rechaza recordatorios y tokens que referencian citas de otro negocio", async () => {
    const citaB = await insertarCita({
      businessId: ids.negocios.b,
      customerId: ids.clientes.b,
      memberId: ids.miembros.b1,
      serviceId: ids.servicios.b1,
      inicio: "2030-04-03T11:00:00Z",
      fin: "2030-04-03T11:30:00Z",
    });
    await esperarCodigoError(
      sqlMig()`
        insert into public.reminders (business_id, appointment_id, canal, tipo, programado_para)
        values (
          ${ids.negocios.a}::uuid,
          ${citaB}::uuid,
          'correo',
          '24h',
          '2030-04-02T11:00:00Z'::timestamptz
        )
      `,
      "23503",
    );
    // La misma relación dentro del negocio correcto se acepta.
    await sqlMig()`
      insert into public.reminders (business_id, appointment_id, canal, tipo, programado_para)
      values (
        ${ids.negocios.b}::uuid,
        ${citaB}::uuid,
        'correo',
        '24h',
        '2030-04-02T11:00:00Z'::timestamptz
      )
    `;

    const citaA = await insertarCita({
      inicio: "2030-04-03T11:00:00Z",
      fin: "2030-04-03T11:30:00Z",
    });
    await esperarCodigoError(
      sqlMig()`
        insert into public.appointment_tokens (
          business_id, appointment_id, token_hash, proposito, expira_en
        )
        values (
          ${ids.negocios.b}::uuid,
          ${citaA}::uuid,
          ${hashToken()},
          'gestion',
          '2030-04-04T00:00:00Z'::timestamptz
        )
      `,
      "23503",
    );
  });
});

describe("clientes, recordatorios, tokens y webhooks", () => {
  it("normaliza teléfonos a E.164 +57 y rechaza duplicados dentro del mismo negocio", async () => {
    await esperarCodigoError(
      sqlMig()`
        insert into public.customers (business_id, nombre, telefono)
        values (${ids.negocios.a}::uuid, 'Duplicado A', ${datos.telefonoA})
      `,
      "23505",
    );
    // El mismo teléfono puede existir en otro negocio.
    const clienteOtroNegocio = randomUUID();
    await sqlMig()`
      insert into public.customers (id, business_id, nombre, telefono)
      values (
        ${clienteOtroNegocio}::uuid,
        ${ids.negocios.b}::uuid,
        'Mismo teléfono en B',
        ${datos.telefonoA}
      )
    `;
    await esperarCodigoError(
      sqlMig()`
        insert into public.customers (business_id, nombre, telefono)
        values (${ids.negocios.a}::uuid, 'Sin prefijo', '3001234567')
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.customers (business_id, nombre, telefono)
        values (${ids.negocios.a}::uuid, 'Corto', '+57300123456')
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.customers (business_id, nombre, telefono)
        values (${ids.negocios.a}::uuid, '   ', ${telefonoColombiano()})
      `,
      "23514",
    );
  });

  it("recordatorios: unicidad por cita/tipo/canal y checks de estado y canal", async () => {
    const cita = await insertarCita({
      inicio: "2030-04-04T10:00:00Z",
      fin: "2030-04-04T10:30:00Z",
    });
    const recordatorio = randomUUID();
    await sqlMig()`
      insert into public.reminders (
        id, business_id, appointment_id, canal, tipo, programado_para
      )
      values (
        ${recordatorio}::uuid,
        ${ids.negocios.a}::uuid,
        ${cita}::uuid,
        'correo',
        '24h',
        '2030-04-03T10:00:00Z'::timestamptz
      )
    `;
    const [fila] = await filasMigracion<{
      estado: string;
      intentos: number;
    }>(
      sqlMig()`
        select estado, intentos from public.reminders where id = ${recordatorio}::uuid
      `,
    );
    expect(fila).toEqual({ estado: "programado", intentos: 0 });

    await esperarCodigoError(
      sqlMig()`
        insert into public.reminders (
          business_id, appointment_id, canal, tipo, programado_para
        )
        values (
          ${ids.negocios.a}::uuid,
          ${cita}::uuid,
          'correo',
          '24h',
          '2030-04-03T11:00:00Z'::timestamptz
        )
      `,
      "23505",
    );
    // Mismo tipo con otro canal o distinto tipo con el mismo canal sí se permiten.
    await sqlMig()`
      insert into public.reminders (
        business_id, appointment_id, canal, tipo, programado_para
      )
      values (
        ${ids.negocios.a}::uuid,
        ${cita}::uuid,
        'whatsapp',
        '24h',
        '2030-04-03T10:00:00Z'::timestamptz
      )
    `;
    await sqlMig()`
      insert into public.reminders (
        business_id, appointment_id, canal, tipo, programado_para
      )
      values (
        ${ids.negocios.a}::uuid,
        ${cita}::uuid,
        'correo',
        '2h',
        '2030-04-04T08:00:00Z'::timestamptz
      )
    `;
    await esperarCodigoError(
      sqlMig()`
        insert into public.reminders (
          business_id, appointment_id, canal, tipo, programado_para
        )
        values (
          ${ids.negocios.a}::uuid,
          ${cita}::uuid,
          'sms',
          'confirmacion',
          '2030-04-04T10:00:00Z'::timestamptz
        )
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.reminders (
          business_id, appointment_id, canal, tipo, programado_para, estado
        )
        values (
          ${ids.negocios.a}::uuid,
          ${cita}::uuid,
          'correo',
          'confirmacion',
          '2030-04-04T10:00:00Z'::timestamptz,
          'desconocido'
        )
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.reminders (
          business_id, appointment_id, canal, tipo, programado_para, intentos
        )
        values (
          ${ids.negocios.a}::uuid,
          ${cita}::uuid,
          'correo',
          'confirmacion',
          '2030-04-04T10:00:00Z'::timestamptz,
          -1
        )
      `,
      "23514",
    );
  });

  it("tokens: hash hexadecimal de 64 caracteres único y propósito válido", async () => {
    const cita = await insertarCita({
      inicio: "2030-04-05T10:00:00Z",
      fin: "2030-04-05T10:30:00Z",
    });
    const tokenHash = hashToken();
    await sqlMig()`
      insert into public.appointment_tokens (
        business_id, appointment_id, token_hash, proposito, expira_en
      )
      values (
        ${ids.negocios.a}::uuid,
        ${cita}::uuid,
        ${tokenHash},
        'gestion',
        '2030-04-06T00:00:00Z'::timestamptz
      )
    `;
    await esperarCodigoError(
      sqlMig()`
        insert into public.appointment_tokens (
          business_id, appointment_id, token_hash, proposito, expira_en
        )
        values (
          ${ids.negocios.a}::uuid,
          ${cita}::uuid,
          ${tokenHash},
          'calendario',
          '2030-04-06T00:00:00Z'::timestamptz
        )
      `,
      "23505",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.appointment_tokens (
          business_id, appointment_id, token_hash, proposito, expira_en
        )
        values (
          ${ids.negocios.a}::uuid,
          ${cita}::uuid,
          'no-es-un-hash',
          'gestion',
          '2030-04-06T00:00:00Z'::timestamptz
        )
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.appointment_tokens (
          business_id, appointment_id, token_hash, proposito, expira_en
        )
        values (
          ${ids.negocios.a}::uuid,
          ${cita}::uuid,
          ${hashToken()},
          'otro',
          '2030-04-06T00:00:00Z'::timestamptz
        )
      `,
      "23514",
    );
  });

  it("webhook_events es idempotente por proveedor y evento", async () => {
    const proveedor = `dominio-${runId}`;
    await sqlMig()`
      insert into public.webhook_events (proveedor, event_id, tipo, payload)
      values (${proveedor}, 'evt-1', 'pago', '{"ok":true}'::jsonb)
    `;
    await esperarCodigoError(
      sqlMig()`
        insert into public.webhook_events (proveedor, event_id)
        values (${proveedor}, 'evt-1')
      `,
      "23505",
    );
    await sqlMig()`
      insert into public.webhook_events (proveedor, event_id)
      values (${`${proveedor}-otro`}, 'evt-1')
    `;
    await esperarCodigoError(
      sqlMig()`
        insert into public.webhook_events (proveedor, event_id)
        values ('   ', 'evt-2')
      `,
      "23514",
    );
    await esperarCodigoError(
      sqlMig()`
        insert into public.webhook_events (proveedor, event_id)
        values (${proveedor}, '   ')
      `,
      "23514",
    );
  });
});

describe("índice de disponibilidad", () => {
  it("EXPLAIN de la consulta de disponibilidad usa appointments(member_id, inicio)", async () => {
    // Volumen y dispersión realistas. Con una tabla casi vacía el planificador
    // prefiere el índice de la restricción de exclusión, que solo sirve la
    // igualdad de `member_id` y deja el rango de fechas como filtro.
    await sqlMig()`
      insert into public.appointments (
        business_id, customer_id, member_id, service_id,
        servicio_nombre, duracion_min, precio_centavos, inicio, fin
      )
      select
        ${ids.negocios.a}::uuid,
        ${ids.clientes.a}::uuid,
        ${ids.miembros.a1}::uuid,
        ${ids.servicios.a1}::uuid,
        'Corte de prueba',
        30,
        5000000,
        fecha,
        fecha + interval '30 minutes'
      from generate_series(
        '2029-01-01T00:00:00Z'::timestamptz,
        '2035-01-01T00:00:00Z'::timestamptz,
        interval '1 day'
      ) as fecha
    `;
    await sqlMig()`analyze public.appointments`;

    const plan = await sqlMigracion!.begin(async (tx) => {
      await tx.unsafe("set local enable_seqscan = off");
      const filas = await tx<{ "QUERY PLAN": string }[]>`
        explain (costs off)
        select id
        from public.appointments
        where member_id = ${ids.miembros.a1}::uuid
          and estado <> 'cancelada'
          and inicio >= '2030-04-01T00:00:00Z'::timestamptz
          and inicio < '2030-04-08T00:00:00Z'::timestamptz
      `;
      return filas.map((fila) => fila["QUERY PLAN"]).join("\n");
    });
    expect(plan).toContain("appointments_member_id_inicio_idx");
  });
});
