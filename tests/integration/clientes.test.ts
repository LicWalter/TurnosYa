import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conUsuario } from "@/lib/db/tenant";
import { customers } from "@/lib/db/schema";
import { crearReservaPublica } from "@/features/reservas/reserva";
import {
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  formatearRangoHorarioBogota,
  sumarDiasFechaLocal,
} from "@/lib/fechas";
import type { ContextoNegocio } from "@/features/negocio/queries";
import { construirCriterioBusquedaClientes } from "@/features/clientes/busqueda";
import {
  consultarClientes,
  consultarDetalleCliente,
} from "@/features/clientes/queries";
import {
  actualizarNotasClienteEnBd,
  listarHistorialClienteEnBd,
  type ContextoClientes,
} from "@/features/clientes/repositorio";
import { conectarMigracion, crearUsuarioAuth } from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

const ids = {
  usuarios: {
    ownerA: randomUUID(),
    staffA: randomUUID(),
    ownerB: randomUUID(),
  },
  negocios: {
    a: randomUUID(),
    b: randomUUID(),
  },
  suscripciones: {
    a: randomUUID(),
    b: randomUUID(),
  },
  miembros: {
    ownerA: randomUUID(),
    staffA: randomUUID(),
    ownerB: randomUUID(),
  },
  servicios: {
    a: randomUUID(),
  },
  clientes: {
    ana: randomUUID(),
    carlos: randomUUID(),
    anaB: randomUUID(),
  },
};

const datos = {
  slugs: {
    a: `clientes-a-${runId}`,
    b: `clientes-b-${runId}`,
  },
  nombreNegocioA: `Estudio Clientes A ${runId}`,
  nombreNegocioB: `Estudio Clientes B ${runId}`,
  nombreServicioA: "Corte Clientes A",
};

let sqlMigracion: Sql | undefined;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
}

function claveUnica(): string {
  return createHash("sha256").update(randomUUID()).digest("hex");
}

function instante(fechaLocal: string, horaLocal: string): string {
  const valor = fechaLocalHoraBogotaAUtc(fechaLocal, horaLocal);
  if (!valor) {
    throw new Error(`Fecha u hora local inválida en la prueba: ${horaLocal}`);
  }
  return valor.toISOString();
}

function fechaFutura(dias: number): string {
  const hoy = fechaLocalBogota(new Date());
  const fecha = sumarDiasFechaLocal(hoy, dias);
  if (!fecha) {
    throw new Error("No se pudo calcular la fecha local de la prueba.");
  }
  return fecha;
}

const contextoOwnerA: ContextoNegocio = {
  miembroId: ids.miembros.ownerA,
  rol: "owner",
  nombreMiembro: "Owner A",
  negocioId: ids.negocios.a,
  nombreNegocio: datos.nombreNegocioA,
  slug: datos.slugs.a,
  eliminarDespuesDe: null,
};
const contextoStaffA: ContextoNegocio = {
  miembroId: ids.miembros.staffA,
  rol: "staff",
  nombreMiembro: "Staff A",
  negocioId: ids.negocios.a,
  nombreNegocio: datos.nombreNegocioA,
  slug: datos.slugs.a,
  eliminarDespuesDe: null,
};
const contextoOwnerB: ContextoNegocio = {
  miembroId: ids.miembros.ownerB,
  rol: "owner",
  nombreMiembro: "Owner B",
  negocioId: ids.negocios.b,
  nombreNegocio: datos.nombreNegocioB,
  slug: datos.slugs.b,
  eliminarDespuesDe: null,
};

const contextoRepoOwnerA: ContextoClientes = {
  negocioId: ids.negocios.a,
  rol: "owner",
};
const contextoRepoStaffA: ContextoClientes = {
  negocioId: ids.negocios.a,
  rol: "staff",
};
const contextoRepoOwnerB: ContextoClientes = {
  negocioId: ids.negocios.b,
  rol: "owner",
};

beforeAll(async () => {
  sqlMigracion = conectarMigracion();
  const db = sqlMig();

  for (const [nombre, id] of Object.entries(ids.usuarios)) {
    await crearUsuarioAuth(
      db,
      id,
      `clientes-${nombre.toLowerCase()}-${runId}@ejemplo.test`,
    );
  }

  await db`
    insert into public.businesses (
      id, nombre, slug, slot_interval_min, min_advance_min, max_advance_days
    )
    values
      (${ids.negocios.a}::uuid, ${datos.nombreNegocioA}, ${datos.slugs.a}, 15, 0, 60),
      (${ids.negocios.b}::uuid, ${datos.nombreNegocioB}, ${datos.slugs.b}, 15, 0, 60)
  `;

  await db`
    insert into public.subscriptions (id, business_id, plan, estado)
    values
      (${ids.suscripciones.a}::uuid, ${ids.negocios.a}::uuid, 'pro', 'activa'),
      (${ids.suscripciones.b}::uuid, ${ids.negocios.b}::uuid, 'pro', 'activa')
  `;

  await db`
    insert into public.members (
      id, business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion
    )
    values
      (${ids.miembros.ownerA}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.ownerA}::uuid, 'owner', 'Owner A', true, true, 'aceptada'),
      (${ids.miembros.staffA}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.staffA}::uuid, 'staff', 'Staff A', true, false, 'aceptada'),
      (${ids.miembros.ownerB}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.ownerB}::uuid, 'owner', 'Owner B', true, true, 'aceptada')
  `;

  await db`
    insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
    values (${ids.servicios.a}::uuid, ${ids.negocios.a}::uuid, ${datos.nombreServicioA}, 30, 5000000, true)
  `;

  await db`
    insert into public.member_services (business_id, member_id, service_id)
    values (${ids.negocios.a}::uuid, ${ids.miembros.ownerA}::uuid, ${ids.servicios.a}::uuid)
  `;

  for (let diaSemana = 0; diaSemana <= 6; diaSemana += 1) {
    await db`
      insert into public.working_hours (
        business_id, member_id, dia_semana, hora_inicio, hora_fin
      )
      values (
        ${ids.negocios.a}::uuid, ${ids.miembros.ownerA}::uuid,
        ${diaSemana}, '09:00', '18:00'
      )
    `;
  }

  await db`
    insert into public.customers (
      id, business_id, nombre, telefono, correo, autoriza_datos, autoriza_whatsapp
    )
    values
      (${ids.clientes.ana}::uuid, ${ids.negocios.a}::uuid, 'Ana María Clientes', '+573001110001', 'ana@ejemplo.test', true, false),
      (${ids.clientes.carlos}::uuid, ${ids.negocios.a}::uuid, 'Carlos Pérez', '+573002220002', null, true, false),
      (${ids.clientes.anaB}::uuid, ${ids.negocios.b}::uuid, 'Ana Ajena B', '+573009990009', 'ana-b@ejemplo.test', true, true)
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
  await db`delete from public.member_services where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.working_hours where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.time_off where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.services where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.subscriptions where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.members where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.businesses where id = any(${negocios}::uuid[])`;
  await db`delete from auth.users where id = any(${Object.values(ids.usuarios)}::uuid[])`;
  await db.end();
  sqlMigracion = undefined;
});

describe("clientes e historial", () => {
  it("una reserva pública crea el cliente con teléfono normalizado y reutiliza la fila", async () => {
    const fecha = fechaFutura(3);
    const solicitudBase = {
      servicioId: ids.servicios.a,
      miembroId: null,
      cliente: {
        nombre: "Cliente Upsert Uno",
        telefono: "300 444 5566",
        correo: "uno@ejemplo.test",
        autorizaDatos: true,
        autorizaWhatsapp: false,
      },
      idempotencia: `clientes-${randomUUID()}`,
    };

    const primero = await crearReservaPublica(
      datos.slugs.a,
      { ...solicitudBase, inicio: instante(fecha, "10:00") },
      claveUnica(),
    );
    expect(primero.ok).toBe(true);
    if (!primero.ok) {
      throw new Error(`La primera reserva falló: ${primero.codigo}`);
    }

    const segundo = await crearReservaPublica(
      datos.slugs.a,
      {
        ...solicitudBase,
        inicio: instante(fecha, "10:30"),
        cliente: {
          nombre: "Cliente Upsert Dos",
          telefono: "+57 300-444-5566",
          correo: "",
          autorizaDatos: true,
          autorizaWhatsapp: true,
        },
        idempotencia: `clientes-${randomUUID()}`,
      },
      claveUnica(),
    );
    expect(segundo.ok).toBe(true);
    if (!segundo.ok) {
      throw new Error(`La segunda reserva falló: ${segundo.codigo}`);
    }

    const encontrados = await consultarClientes(
      ids.usuarios.ownerA,
      contextoOwnerA,
      "300 444 5566",
    );
    expect(encontrados).toHaveLength(1);
    const cliente = encontrados[0];
    expect(cliente.telefono).toBe("+573004445566");
    expect(cliente.nombre).toBe("Cliente Upsert Dos");
    expect(cliente.correo).toBe("uno@ejemplo.test");
    expect(cliente.totalCitas).toBe(2);

    const filas = await sqlMig()<
      { total: number }[]
    >`select count(*)::int as total from public.customers
      where business_id = ${ids.negocios.a}::uuid
        and telefono = '+573004445566'`;
    expect(filas[0]?.total).toBe(1);

    const detalle = await consultarDetalleCliente(
      ids.usuarios.ownerA,
      contextoOwnerA,
      cliente.id,
    );
    expect(detalle).not.toBeNull();
    if (!detalle) {
      return;
    }
    expect(detalle.cliente.nombre).toBe("Cliente Upsert Dos");
    expect(detalle.cliente.autorizaDatos).toBe(true);
    expect(detalle.cliente.autorizaWhatsapp).toBe(true);
    expect(detalle.historial).toHaveLength(2);
    expect(
      detalle.historial.every((cita) => cita.estado === "confirmada"),
    ).toBe(true);
    expect(
      detalle.historial.every(
        (cita) =>
          cita.servicioNombre === datos.nombreServicioA &&
          cita.profesionalNombre === "Owner A",
      ),
    ).toBe(true);
    expect(detalle.historial[0].inicio > detalle.historial[1].inicio).toBe(
      true,
    );
  });

  it("el dueño lista y busca por nombre o teléfono sin mezclar negocios ni exponer al staff", async () => {
    const todos = await consultarClientes(
      ids.usuarios.ownerA,
      contextoOwnerA,
      "",
    );
    const idsTodos = todos.map((cliente) => cliente.id);
    expect(idsTodos).toContain(ids.clientes.ana);
    expect(idsTodos).toContain(ids.clientes.carlos);
    expect(idsTodos).not.toContain(ids.clientes.anaB);

    const porNombre = await consultarClientes(
      ids.usuarios.ownerA,
      contextoOwnerA,
      "  ana ",
    );
    expect(porNombre.map((cliente) => cliente.id)).toEqual([ids.clientes.ana]);

    const porTelefonoCompleto = await consultarClientes(
      ids.usuarios.ownerA,
      contextoOwnerA,
      "300 111 0001",
    );
    expect(porTelefonoCompleto.map((cliente) => cliente.id)).toEqual([
      ids.clientes.ana,
    ]);

    const porTelefonoParcial = await consultarClientes(
      ids.usuarios.ownerA,
      contextoOwnerA,
      "2220",
    );
    expect(porTelefonoParcial.map((cliente) => cliente.id)).toEqual([
      ids.clientes.carlos,
    ]);

    const comodin = await consultarClientes(
      ids.usuarios.ownerA,
      contextoOwnerA,
      "%",
    );
    expect(comodin).toEqual([]);

    const telefonoAjeno = await consultarClientes(
      ids.usuarios.ownerA,
      contextoOwnerA,
      "999 0009",
    );
    expect(telefonoAjeno).toEqual([]);

    const soloB = await consultarClientes(
      ids.usuarios.ownerB,
      contextoOwnerB,
      "ana",
    );
    expect(soloB.map((cliente) => cliente.id)).toEqual([ids.clientes.anaB]);

    const detalleAjeno = await consultarDetalleCliente(
      ids.usuarios.ownerA,
      contextoOwnerA,
      ids.clientes.anaB,
    );
    expect(detalleAjeno).toBeNull();

    const historialAjeno = await conUsuario(ids.usuarios.ownerB, (db) =>
      listarHistorialClienteEnBd(db, contextoRepoOwnerB, ids.clientes.ana),
    );
    expect(historialAjeno).toEqual([]);

    const listaStaff = await consultarClientes(
      ids.usuarios.staffA,
      contextoStaffA,
      "",
    );
    expect(listaStaff).toEqual([]);
    const detalleStaff = await consultarDetalleCliente(
      ids.usuarios.staffA,
      contextoStaffA,
      ids.clientes.ana,
    );
    expect(detalleStaff).toBeNull();
    const historialStaff = await conUsuario(ids.usuarios.staffA, (db) =>
      listarHistorialClienteEnBd(db, contextoRepoStaffA, ids.clientes.ana),
    );
    expect(historialStaff).toEqual([]);

    const lecturaDirectaStaff = await conUsuario(ids.usuarios.staffA, (db) =>
      db.select({ id: customers.id }).from(customers),
    );
    expect(lecturaDirectaStaff).toEqual([]);
  });

  it("muestra el historial correcto en hora de Bogotá y permite editar notas solo al dueño", async () => {
    const citaVieja = randomUUID();
    const citaNueva = randomUUID();
    const db = sqlMig();

    await db`
      insert into public.appointments (
        id, business_id, customer_id, member_id, service_id,
        servicio_nombre, duracion_min, precio_centavos, precio_final_centavos,
        inicio, fin, estado
      )
      values
        (
          ${citaVieja}::uuid, ${ids.negocios.a}::uuid,
          ${ids.clientes.ana}::uuid, ${ids.miembros.ownerA}::uuid,
          ${ids.servicios.a}::uuid, 'Corte Clásico Historial', 30, 5000000,
          4500000, '2031-03-10T14:00:00Z'::timestamptz,
          '2031-03-10T14:30:00Z'::timestamptz, 'atendida'
        ),
        (
          ${citaNueva}::uuid, ${ids.negocios.a}::uuid,
          ${ids.clientes.ana}::uuid, ${ids.miembros.ownerA}::uuid,
          ${ids.servicios.a}::uuid, 'Corte Clásico Historial', 30, 5000000,
          null, '2031-03-11T15:00:00Z'::timestamptz,
          '2031-03-11T15:30:00Z'::timestamptz, 'confirmada'
        )
    `;

    const detalle = await consultarDetalleCliente(
      ids.usuarios.ownerA,
      contextoOwnerA,
      ids.clientes.ana,
    );
    expect(detalle).not.toBeNull();
    if (!detalle) {
      return;
    }
    expect(detalle.historial.map((cita) => cita.id)).toEqual([
      citaNueva,
      citaVieja,
    ]);

    const [nueva, vieja] = detalle.historial;
    expect(nueva.estado).toBe("confirmada");
    expect(nueva.servicioNombre).toBe("Corte Clásico Historial");
    expect(nueva.duracionMin).toBe(30);
    expect(nueva.precioCentavos).toBe(5000000);
    expect(nueva.precioFinalCentavos).toBeNull();
    expect(nueva.profesionalNombre).toBe("Owner A");
    expect(
      formatearRangoHorarioBogota(new Date(nueva.inicio), new Date(nueva.fin)),
    ).toBe("11/03/2031, 10:00 a 10:30");

    expect(vieja.estado).toBe("atendida");
    expect(vieja.precioFinalCentavos).toBe(4500000);
    expect(
      formatearRangoHorarioBogota(new Date(vieja.inicio), new Date(vieja.fin)),
    ).toBe("10/03/2031, 09:00 a 09:30");

    const guardado = await conUsuario(ids.usuarios.ownerA, (trabajo) =>
      actualizarNotasClienteEnBd(trabajo, contextoRepoOwnerA, {
        id: ids.clientes.ana,
        notas: "Prefiere cita por la tarde",
      }),
    );
    expect(guardado?.notas).toBe("Prefiere cita por la tarde");

    const intentoStaff = await conUsuario(ids.usuarios.staffA, (trabajo) =>
      actualizarNotasClienteEnBd(trabajo, contextoRepoStaffA, {
        id: ids.clientes.ana,
        notas: "No permitido",
      }),
    );
    expect(intentoStaff).toBeNull();

    const intentoStaffDirecto = await conUsuario(
      ids.usuarios.staffA,
      (trabajo) =>
        trabajo
          .update(customers)
          .set({ notas: "Intrusión staff" })
          .where(eq(customers.id, ids.clientes.ana))
          .returning({ id: customers.id }),
    );
    expect(intentoStaffDirecto).toEqual([]);

    const intentoAjeno = await conUsuario(ids.usuarios.ownerB, (trabajo) =>
      actualizarNotasClienteEnBd(trabajo, contextoRepoOwnerB, {
        id: ids.clientes.ana,
        notas: "No permitido B",
      }),
    );
    expect(intentoAjeno).toBeNull();

    const trasIntentos = await consultarDetalleCliente(
      ids.usuarios.ownerA,
      contextoOwnerA,
      ids.clientes.ana,
    );
    expect(trasIntentos?.cliente.notas).toBe("Prefiere cita por la tarde");

    const limpio = await conUsuario(ids.usuarios.ownerA, (trabajo) =>
      actualizarNotasClienteEnBd(trabajo, contextoRepoOwnerA, {
        id: ids.clientes.ana,
        notas: null,
      }),
    );
    expect(limpio?.notas).toBeNull();

    const final = await consultarDetalleCliente(
      ids.usuarios.ownerA,
      contextoOwnerA,
      ids.clientes.ana,
    );
    expect(final?.cliente.notas).toBeNull();
    expect(final?.historial).toHaveLength(2);

    const idInvalido = await consultarDetalleCliente(
      ids.usuarios.ownerA,
      contextoOwnerA,
      "no-es-uuid",
    );
    expect(idInvalido).toBeNull();

    const criterio = construirCriterioBusquedaClientes("Ana");
    expect(criterio.patronNombre).toBe("%Ana%");
  });
});
