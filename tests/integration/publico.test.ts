import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  calcularDisponibilidad,
  type ProfesionalDisponibilidad,
} from "@/features/reservas/disponibilidad";
import {
  obtenerDisponibilidadPublica,
  obtenerNegocioPublico,
} from "@/features/reservas/publico";
import type {
  DatosNegocioPublico,
  RespuestaDisponibilidadPublica,
} from "@/features/reservas/types";
import { conAnonimo } from "@/lib/db/tenant";
import {
  fechaHoraLocalBogotaAUtc,
  fechaUtcAInputLocalBogota,
} from "@/lib/fechas";
import {
  conectarMigracion,
  crearUsuarioAuth,
  esperarCodigoError,
} from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

const ids = {
  usuarios: {
    a1: randomUUID(),
    a2: randomUUID(),
    a3: randomUUID(),
    a4: randomUUID(),
    b1: randomUUID(),
  },
  negocios: {
    a: randomUUID(),
    b: randomUUID(),
  },
  miembros: {
    a1: randomUUID(),
    a2: randomUUID(),
    a3: randomUUID(),
    a4: randomUUID(),
    b1: randomUUID(),
  },
  servicios: {
    activo: randomUUID(),
    inactivo: randomUUID(),
    b: randomUUID(),
  },
  cliente: randomUUID(),
  cita: randomUUID(),
};

const datos = {
  slugA: `publico-a-${runId}`,
  slugB: `publico-b-${runId}`,
  fecha: "2030-04-01",
  ahora: new Date("2030-04-01T12:00:00.000Z"),
  clienteNombre: `Cliente Privado ${runId}`,
  clienteTelefono: "+573001112233",
};

let sqlMigracion: Sql | undefined;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
}

function localAUtc(hora: string): Date {
  const fecha = fechaHoraLocalBogotaAUtc(`${datos.fecha}T${hora}`);
  if (!fecha) {
    throw new Error(`Hora inválida de prueba: ${hora}`);
  }
  return fecha;
}

beforeAll(async () => {
  sqlMigracion = conectarMigracion();
  const db = sqlMig();

  for (const [nombre, id] of Object.entries(ids.usuarios)) {
    await crearUsuarioAuth(db, id, `publico-${nombre}-${runId}@ejemplo.test`);
  }

  await db`
    insert into public.businesses (
      id, nombre, slug, slot_interval_min, min_advance_min, max_advance_days
    )
    values
      (${ids.negocios.a}::uuid, ${`Estudio Público ${runId}`}, ${datos.slugA}, 15, 0, 60),
      (${ids.negocios.b}::uuid, ${`Estudio Ajeno ${runId}`}, ${datos.slugB}, 15, 30, 60)
  `;

  await db`
    insert into public.members (id, business_id, user_id, rol, nombre, activo, es_atendible)
    values
      (${ids.miembros.a1}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.a1}::uuid, 'owner', 'Ana Activa', true, true),
      (${ids.miembros.a2}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.a2}::uuid, 'staff', 'Beto Activo', true, true),
      (${ids.miembros.a3}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.a3}::uuid, 'staff', 'Carla Inactiva', false, true),
      (${ids.miembros.a4}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.a4}::uuid, 'staff', 'Diego No Atendible', true, false),
      (${ids.miembros.b1}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.b1}::uuid, 'owner', 'Elena Ajena', true, true)
  `;

  await db`
    insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
    values
      (${ids.servicios.activo}::uuid, ${ids.negocios.a}::uuid, 'Corte público', 30, 5000000, true),
      (${ids.servicios.inactivo}::uuid, ${ids.negocios.a}::uuid, 'Servicio oculto', 30, 4000000, false),
      (${ids.servicios.b}::uuid, ${ids.negocios.b}::uuid, 'Servicio ajeno', 30, 6000000, true)
  `;

  await db`
    insert into public.member_services (business_id, member_id, service_id)
    values
      (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, ${ids.servicios.activo}::uuid),
      (${ids.negocios.a}::uuid, ${ids.miembros.a2}::uuid, ${ids.servicios.activo}::uuid),
      (${ids.negocios.a}::uuid, ${ids.miembros.a3}::uuid, ${ids.servicios.activo}::uuid),
      (${ids.negocios.a}::uuid, ${ids.miembros.a4}::uuid, ${ids.servicios.activo}::uuid),
      (${ids.negocios.b}::uuid, ${ids.miembros.b1}::uuid, ${ids.servicios.b}::uuid)
  `;

  await db`
    insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
    values
      (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, 1, '09:00', '11:00'),
      (${ids.negocios.a}::uuid, ${ids.miembros.a2}::uuid, 1, '09:00', '11:00'),
      (${ids.negocios.a}::uuid, ${ids.miembros.a3}::uuid, 1, '09:00', '11:00'),
      (${ids.negocios.a}::uuid, ${ids.miembros.a4}::uuid, 1, '09:00', '11:00'),
      (${ids.negocios.b}::uuid, ${ids.miembros.b1}::uuid, 1, '09:00', '11:00')
  `;

  await db`
    insert into public.time_off (business_id, member_id, inicio, fin, motivo)
    values (
      ${ids.negocios.a}::uuid,
      ${ids.miembros.a2}::uuid,
      ${localAUtc("10:30")},
      ${localAUtc("11:00")},
      'Bloqueo de prueba'
    )
  `;

  await db`
    insert into public.customers (id, business_id, nombre, telefono)
    values (
      ${ids.cliente}::uuid,
      ${ids.negocios.a}::uuid,
      ${datos.clienteNombre},
      ${datos.clienteTelefono}
    )
  `;

  await db`
    insert into public.appointments (
      id, business_id, customer_id, member_id, service_id,
      servicio_nombre, duracion_min, precio_centavos,
      inicio, fin, estado, origen
    )
    values (
      ${ids.cita}::uuid,
      ${ids.negocios.a}::uuid,
      ${ids.cliente}::uuid,
      ${ids.miembros.a1}::uuid,
      ${ids.servicios.activo}::uuid,
      'Corte público', 30, 5000000,
      ${localAUtc("09:30")},
      ${localAUtc("10:00")},
      'confirmada', 'publico'
    )
  `;
});

afterAll(async () => {
  if (!sqlMigracion) {
    return;
  }
  const db = sqlMigracion;
  const negocios = [ids.negocios.a, ids.negocios.b];
  await db`delete from public.rate_limits where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.appointment_tokens where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.reminders where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.appointments where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.customers where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.time_off where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.working_hours where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.member_services where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.services where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.members where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.businesses where id = any(${negocios}::uuid[])`;
  await db`delete from auth.users where id = any(${Object.values(ids.usuarios)}::uuid[])`;
  await sqlMigracion.end();
  sqlMigracion = undefined;
});

describe("lectura pública por slug (anon)", () => {
  it("anon no puede consultar tablas directamente", async () => {
    for (const tabla of [
      "businesses",
      "members",
      "services",
      "working_hours",
      "customers",
      "appointments",
    ]) {
      await esperarCodigoError(
        conAnonimo(async (db) => {
          await db.execute(sql.raw(`select * from public.${tabla} limit 1`));
        }),
        "42501",
      );
    }
  });

  it("negocio_publico solo devuelve servicios activos y profesionales atendibles del negocio", async () => {
    const fila = await conAnonimo(async (db) => {
      const resultado = await db.execute(
        sql`select public.negocio_publico(${datos.slugA}) as datos`,
      );
      return Array.from(
        resultado as unknown as readonly { datos: DatosNegocioPublico }[],
      )[0];
    });
    const negocio = fila?.datos;
    expect(negocio).toBeDefined();
    expect(negocio?.negocio).toMatchObject({
      nombre: `Estudio Público ${runId}`,
      slug: datos.slugA,
      zonaHoraria: "America/Bogota",
      moneda: "COP",
    });
    expect(negocio?.servicios).toEqual([
      {
        id: ids.servicios.activo,
        nombre: "Corte público",
        duracionMin: 30,
        precioCentavos: 5000000,
      },
    ]);
    expect(negocio?.profesionales.map((profesional) => profesional.id)).toEqual(
      [ids.miembros.a1, ids.miembros.a2],
    );
    expect(
      negocio?.profesionales.every(
        (profesional) => profesional.servicios.length === 1,
      ),
    ).toBe(true);
    const texto = JSON.stringify(negocio);
    expect(texto).not.toContain(datos.clienteNombre);
    expect(texto).not.toContain(datos.clienteTelefono);
    expect(texto).not.toContain(ids.servicios.b);
    expect(texto).not.toContain(ids.miembros.b1);
  });

  it("disponibilidad_publica devuelve datos sin PII y rechaza inactivos o ajenos", async () => {
    const fila = await conAnonimo(async (db) => {
      const resultado = await db.execute(
        sql`select public.disponibilidad_publica(
          ${datos.slugA},
          ${ids.servicios.activo}::uuid,
          null,
          ${datos.fecha}::date,
          ${datos.fecha}::date
        ) as datos`,
      );
      return Array.from(
        resultado as unknown as readonly { datos: unknown }[],
      )[0];
    });
    const datosRpc = fila?.datos as {
      negocio: {
        slotIntervalMin: number;
        minAdvanceMin: number;
        maxAdvanceDays: number;
      };
      servicio: { id: string };
      profesionales: Array<{
        id: string;
        tramos: unknown[];
        bloqueos: Array<{ inicio: string; fin: string }>;
        citas: Array<{ inicio: string; fin: string }>;
      }>;
    };
    expect(datosRpc.negocio).toEqual({
      slotIntervalMin: 15,
      minAdvanceMin: 0,
      maxAdvanceDays: 60,
    });
    expect(datosRpc.servicio.id).toBe(ids.servicios.activo);
    expect(datosRpc.profesionales.map((profesional) => profesional.id)).toEqual(
      [ids.miembros.a1, ids.miembros.a2],
    );
    const texto = JSON.stringify(datosRpc);
    expect(texto).not.toContain(datos.clienteNombre);
    expect(texto).not.toContain(datos.clienteTelefono);
    expect(texto).not.toContain("customer");
    expect(texto).not.toContain("telefono");

    const noEncontrado = await conAnonimo(async (db) => {
      const resultado = await db.execute(
        sql`select public.disponibilidad_publica(
          ${datos.slugA},
          ${ids.servicios.activo}::uuid,
          ${ids.miembros.b1}::uuid,
          ${datos.fecha}::date,
          ${datos.fecha}::date
        ) as datos`,
      );
      return Array.from(
        resultado as unknown as readonly { datos: unknown }[],
      )[0];
    });
    expect(noEncontrado?.datos).toBeNull();

    const servicioInactivo = await conAnonimo(async (db) => {
      const resultado = await db.execute(
        sql`select public.disponibilidad_publica(
          ${datos.slugA},
          ${ids.servicios.inactivo}::uuid,
          null,
          ${datos.fecha}::date,
          ${datos.fecha}::date
        ) as datos`,
      );
      return Array.from(
        resultado as unknown as readonly { datos: unknown }[],
      )[0];
    });
    expect(servicioInactivo?.datos).toBeNull();
  });

  it("las funciones de servidor validan slug y coinciden con el motor puro", async () => {
    const negocio = await obtenerNegocioPublico(datos.slugA);
    expect(negocio?.servicios).toHaveLength(1);
    expect(await obtenerNegocioPublico("agenda")).toBeNull();
    expect(await obtenerNegocioPublico("no-existe-xyz")).toBeNull();
    expect(await obtenerNegocioPublico(datos.slugB)).not.toBeNull();

    const consulta = {
      servicioId: ids.servicios.activo,
      desde: datos.fecha,
      hasta: datos.fecha,
    };
    const respuesta = await obtenerDisponibilidadPublica(
      datos.slugA,
      consulta,
      datos.ahora,
    );
    expect(respuesta).not.toBeNull();

    const profesionales: ProfesionalDisponibilidad[] = [
      {
        id: ids.miembros.a1,
        nombre: "Ana Activa",
        activo: true,
        esAtendible: true,
        serviciosIds: [ids.servicios.activo],
        tramos: [{ diaSemana: 1, horaInicio: "09:00", horaFin: "11:00" }],
        bloqueos: [],
        citas: [{ inicio: localAUtc("09:30"), fin: localAUtc("10:00") }],
      },
      {
        id: ids.miembros.a2,
        nombre: "Beto Activo",
        activo: true,
        esAtendible: true,
        serviciosIds: [ids.servicios.activo],
        tramos: [{ diaSemana: 1, horaInicio: "09:00", horaFin: "11:00" }],
        bloqueos: [{ inicio: localAUtc("10:30"), fin: localAUtc("11:00") }],
        citas: [],
      },
    ];
    const diasEsperados = calcularDisponibilidad({
      profesionales,
      servicio: { id: ids.servicios.activo, duracionMin: 30 },
      desde: datos.fecha,
      hasta: datos.fecha,
      opciones: {
        ahora: datos.ahora,
        pasoMinutos: 15,
        antelacionMinimaMinutos: 0,
        maximoDiasAdelanto: 60,
      },
    });

    const serializada: RespuestaDisponibilidadPublica = respuesta!;
    expect(serializada.servicio.id).toBe(ids.servicios.activo);
    expect(serializada.dias).toHaveLength(1);
    expect(serializada.dias[0]?.fecha).toBe(datos.fecha);
    expect(serializada.dias[0]?.huecos).toEqual(
      diasEsperados[0]!.huecos.map((hueco) => ({
        inicio: hueco.inicio.toISOString(),
        fin: hueco.fin.toISOString(),
        miembroId: hueco.memberId,
      })),
    );

    const horas = serializada.dias[0]!.huecos.map((hueco) => ({
      hora: fechaUtcAInputLocalBogota(new Date(hueco.inicio)).slice(11),
      miembroId: hueco.miembroId,
    }));
    expect(horas).toEqual([
      { hora: "09:00", miembroId: ids.miembros.a2 },
      { hora: "09:15", miembroId: ids.miembros.a2 },
      { hora: "09:30", miembroId: ids.miembros.a2 },
      { hora: "09:45", miembroId: ids.miembros.a2 },
      { hora: "10:00", miembroId: ids.miembros.a2 },
      { hora: "10:15", miembroId: ids.miembros.a1 },
      { hora: "10:30", miembroId: ids.miembros.a1 },
    ]);

    const conMiembro = await obtenerDisponibilidadPublica(
      datos.slugA,
      { ...consulta, miembroId: ids.miembros.a1 },
      datos.ahora,
    );
    expect(
      conMiembro?.dias[0]?.huecos.map((hueco) =>
        fechaUtcAInputLocalBogota(new Date(hueco.inicio)).slice(11),
      ),
    ).toEqual(["09:00", "10:00", "10:15", "10:30"]);

    expect(
      await obtenerDisponibilidadPublica(
        datos.slugA,
        consulta,
        datos.ahora,
      ).then((valor) =>
        valor?.dias[0]?.huecos.every(
          (hueco) =>
            hueco.miembroId !== ids.miembros.a3 &&
            hueco.miembroId !== ids.miembros.a4,
        ),
      ),
    ).toBe(true);

    expect(
      await obtenerDisponibilidadPublica("agenda", consulta, datos.ahora),
    ).toBeNull();
  });
});
