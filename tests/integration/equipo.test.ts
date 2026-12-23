import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leerErrorBd, type DatosErrorBd } from "@/lib/db/errores";
import { obtenerSqlRuntime } from "@/lib/db";
import { conAnonimo, conUsuario } from "@/lib/db/tenant";
import {
  contarProfesionales,
  derivarDerechos,
  obtenerDerechos,
} from "@/features/suscripcion/derechos";
import {
  aceptarInvitacionEnBd,
  actualizarMiembroEnBd,
  crearInvitacionPendienteEnBd,
  eliminarInvitacionPendienteEnBd,
  listarInvitacionesPendientesEnBd,
  listarMiembrosDeNegocio,
} from "@/features/equipo/repositorio";
import {
  conectarMigracion,
  consultar,
  crearUsuarioAuth,
  esperarCodigoError,
  hashToken,
} from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

function nuevoUsuario(clave: string): { id: string; email: string } {
  return {
    id: randomUUID(),
    email: `equipo-${clave.toLowerCase()}-${runId}@ejemplo.test`,
  };
}

const usuarios = {
  ownerA: nuevoUsuario("ownerA"),
  staffA: nuevoUsuario("staffA"),
  staffA2: nuevoUsuario("staffA2"),
  ownerB: nuevoUsuario("ownerB"),
  ownerG: nuevoUsuario("ownerG"),
  staffG: nuevoUsuario("staffG"),
  ownerE: nuevoUsuario("ownerE"),
  staffE: nuevoUsuario("staffE"),
  ownerInv: nuevoUsuario("ownerInv"),
  invitee1: nuevoUsuario("invitee1"),
  userInactivo: nuevoUsuario("userInactivo"),
  ownerLim: nuevoUsuario("ownerLim"),
  userLim1: nuevoUsuario("userLim1"),
  userLim2: nuevoUsuario("userLim2"),
  userLim3: nuevoUsuario("userLim3"),
  ownerGar: nuevoUsuario("ownerGar"),
  userGar: nuevoUsuario("userGar"),
  ownerBas: nuevoUsuario("ownerBas"),
  staffBas: nuevoUsuario("staffBas"),
  userBas: nuevoUsuario("userBas"),
  ownerConc: nuevoUsuario("ownerConc"),
  userConc: nuevoUsuario("userConc"),
  ownerPro8: nuevoUsuario("ownerPro8"),
  userPro9: nuevoUsuario("userPro9"),
};
const staffPro8 = Array.from({ length: 7 }, (_, indice) =>
  nuevoUsuario(`pro8Staff${indice}`),
);

const negocios = {
  a: randomUUID(),
  b: randomUUID(),
  g: randomUUID(),
  e: randomUUID(),
  inv: randomUUID(),
  lim: randomUUID(),
  gar: randomUUID(),
  bas: randomUUID(),
  conc: randomUUID(),
  pro8: randomUUID(),
};

const planes: Record<keyof typeof negocios, string> = {
  a: "basico",
  b: "pro",
  g: "gratis",
  e: "pro",
  inv: "basico",
  lim: "gratis",
  gar: "gratis",
  bas: "basico",
  conc: "pro",
  pro8: "pro",
};

const miembros = {
  ownerA: randomUUID(),
  staffA: randomUUID(),
  staffA2: randomUUID(),
  pendingA: randomUUID(),
  ownerB: randomUUID(),
  ownerG: randomUUID(),
  staffG: randomUUID(),
  ownerE: randomUUID(),
  staffE: randomUUID(),
  ownerInv: randomUUID(),
  inactivoInv: randomUUID(),
  ownerLim: randomUUID(),
  ownerGar: randomUUID(),
  ownerBas: randomUUID(),
  staffBas: randomUUID(),
  ownerConc: randomUUID(),
  ownerPro8: randomUUID(),
};

const invitaciones = {
  inv1: randomUUID(),
  inv2: randomUUID(),
  invInactivo: randomUUID(),
  pLim1: randomUUID(),
  pLim2: randomUUID(),
  pLim3: randomUUID(),
  pGar: randomUUID(),
  pBas: randomUUID(),
  pConc: randomUUID(),
  pPro: randomUUID(),
  ePendiente: randomUUID(),
};

const servicios = {
  a: randomUUID(),
  e1: randomUUID(),
  e2: randomUUID(),
};

const clientes = { a: randomUUID() };
const citas = { staffA: randomUUID(), staffA2: randomUUID() };

let sqlMigracion: Sql | undefined;
let listo = false;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
}

const todosLosUsuarios = [
  ...Object.values(usuarios).map((usuario) => usuario.id),
  ...staffPro8.map((usuario) => usuario.id),
];
const todosLosNegocios = Object.values(negocios);

async function errorDe(promesa: Promise<unknown>): Promise<DatosErrorBd> {
  let capturado: unknown;
  try {
    await promesa;
  } catch (error) {
    capturado = error;
  }
  expect(
    capturado,
    "Se esperaba un error de base de datos y la operación no falló.",
  ).toBeDefined();
  return leerErrorBd(capturado);
}

beforeAll(async () => {
  sqlMigracion = conectarMigracion();

  for (const usuario of [...Object.values(usuarios), ...staffPro8]) {
    await crearUsuarioAuth(sqlMig(), usuario.id, usuario.email);
  }

  for (const [clave, id] of Object.entries(negocios)) {
    await sqlMig()`
      insert into public.businesses (id, nombre, slug)
      values (
        ${id}::uuid,
        ${`Equipo ${clave} ${runId}`},
        ${`equipo-${clave}-${runId}`}
      )
    `;
    await sqlMig()`
      insert into public.subscriptions (business_id, plan, estado)
      values (${id}::uuid, ${planes[clave as keyof typeof negocios]}, 'prueba')
    `;
  }

  // A: negocio con staff, citas, clientes y una invitación pendiente para RLS.
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values
      (
        ${miembros.ownerA}::uuid, ${negocios.a}::uuid, ${usuarios.ownerA.id}::uuid,
        ${usuarios.ownerA.email}, 'owner', 'Dueña A', true, true, 'aceptada'
      ),
      (
        ${miembros.staffA}::uuid, ${negocios.a}::uuid, ${usuarios.staffA.id}::uuid,
        ${usuarios.staffA.email}, 'staff', 'Staff A', false, true, 'aceptada'
      ),
      (
        ${miembros.staffA2}::uuid, ${negocios.a}::uuid, ${usuarios.staffA2.id}::uuid,
        ${usuarios.staffA2.email}, 'staff', 'Staff A2', false, true, 'aceptada'
      ),
      (
        ${miembros.pendingA}::uuid, ${negocios.a}::uuid, null,
        ${`pendiente-a-${runId}@ejemplo.test`}, 'staff', 'Pendiente A', true,
        false, 'pendiente'
      )
  `;

  await sqlMig()`
    insert into public.services (id, business_id, nombre, duracion_min, precio_centavos)
    values
      (${servicios.a}::uuid, ${negocios.a}::uuid, 'Corte A', 30, 3000000),
      (${servicios.e1}::uuid, ${negocios.e}::uuid, 'Servicio E1', 30, 1000000),
      (${servicios.e2}::uuid, ${negocios.e}::uuid, 'Servicio E2', 45, 2000000)
  `;

  await sqlMig()`
    insert into public.member_services (business_id, member_id, service_id)
    values (${negocios.a}::uuid, ${miembros.staffA}::uuid, ${servicios.a}::uuid)
  `;

  await sqlMig()`
    insert into public.customers (id, business_id, nombre, telefono)
    values (
      ${clientes.a}::uuid, ${negocios.a}::uuid, 'Cliente A', '+573001234567'
    )
  `;

  await sqlMig()`
    insert into public.appointments (
      id, business_id, customer_id, member_id, service_id, servicio_nombre,
      duracion_min, precio_centavos, inicio, fin
    )
    values
      (
        ${citas.staffA}::uuid, ${negocios.a}::uuid, ${clientes.a}::uuid,
        ${miembros.staffA}::uuid, ${servicios.a}::uuid, 'Corte A', 30, 3000000,
        now() + interval '2 days', now() + interval '2 days 30 minutes'
      ),
      (
        ${citas.staffA2}::uuid, ${negocios.a}::uuid, ${clientes.a}::uuid,
        ${miembros.staffA2}::uuid, ${servicios.a}::uuid, 'Corte A', 30, 3000000,
        now() + interval '3 days', now() + interval '3 days 30 minutes'
      )
  `;

  await sqlMig()`
    insert into public.reminders (
      business_id, appointment_id, canal, tipo, programado_para
    )
    values (
      ${negocios.a}::uuid, ${citas.staffA2}::uuid, 'correo', 'confirmacion',
      now() + interval '1 day'
    )
  `;

  await sqlMig()`
    insert into public.appointment_tokens (
      business_id, appointment_id, token_hash, proposito, expira_en
    )
    values (
      ${negocios.a}::uuid, ${citas.staffA2}::uuid, ${hashToken()}, 'gestion',
      now() + interval '7 days'
    )
  `;

  // B: dueño ajeno con plan Pro.
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values (
      ${miembros.ownerB}::uuid, ${negocios.b}::uuid, ${usuarios.ownerB.id}::uuid,
      ${usuarios.ownerB.email}, 'owner', 'Dueño B', true, true, 'aceptada'
    )
  `;

  // G: Gratis en el límite (dueño atendible) con un staff no atendible.
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values
      (
        ${miembros.ownerG}::uuid, ${negocios.g}::uuid, ${usuarios.ownerG.id}::uuid,
        ${usuarios.ownerG.email}, 'owner', 'Dueño G', true, true, 'aceptada'
      ),
      (
        ${miembros.staffG}::uuid, ${negocios.g}::uuid, ${usuarios.staffG.id}::uuid,
        ${usuarios.staffG.email}, 'staff', 'Staff G', false, true, 'aceptada'
      )
  `;

  // E: negocio Pro para gestión de miembros e invitaciones.
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values
      (
        ${miembros.ownerE}::uuid, ${negocios.e}::uuid, ${usuarios.ownerE.id}::uuid,
        ${usuarios.ownerE.email}, 'owner', 'Dueño E', true, true, 'aceptada'
      ),
      (
        ${miembros.staffE}::uuid, ${negocios.e}::uuid, ${usuarios.staffE.id}::uuid,
        ${usuarios.staffE.email}, 'staff', 'Staff E', true, true, 'aceptada'
      )
  `;

  // Inv: plan Básico con dueño no atendible e invitaciones para varias cuentas.
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values
      (
        ${miembros.ownerInv}::uuid, ${negocios.inv}::uuid,
        ${usuarios.ownerInv.id}::uuid, ${usuarios.ownerInv.email}, 'owner',
        'Dueño Inv', false, true, 'aceptada'
      ),
      (
        ${miembros.inactivoInv}::uuid, ${negocios.inv}::uuid,
        ${usuarios.userInactivo.id}::uuid, null, 'staff', 'Miembro inactivo',
        false, false, 'aceptada'
      ),
      (
        ${invitaciones.inv1}::uuid, ${negocios.inv}::uuid, null,
        ${usuarios.invitee1.email}, 'staff', 'Invitada 1', true, false,
        'pendiente'
      ),
      (
        ${invitaciones.inv2}::uuid, ${negocios.inv}::uuid, null,
        ${usuarios.ownerB.email}, 'staff', 'Invitación dueño B', true, false,
        'pendiente'
      ),
      (
        ${invitaciones.invInactivo}::uuid, ${negocios.inv}::uuid, null,
        ${usuarios.userInactivo.email}, 'staff', 'Invitación inactivo', false,
        false, 'pendiente'
      )
  `;

  // Lim: Gratis sin profesionales; invitaciones para concurrencia y cupo.
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values
      (
        ${miembros.ownerLim}::uuid, ${negocios.lim}::uuid,
        ${usuarios.ownerLim.id}::uuid, ${usuarios.ownerLim.email}, 'owner',
        'Dueño Lim', false, true, 'aceptada'
      ),
      (
        ${invitaciones.pLim1}::uuid, ${negocios.lim}::uuid, null,
        ${usuarios.userLim1.email}, 'staff', 'Invitado Lim 1', true, false,
        'pendiente'
      ),
      (
        ${invitaciones.pLim2}::uuid, ${negocios.lim}::uuid, null,
        ${usuarios.userLim2.email}, 'staff', 'Invitado Lim 2', true, false,
        'pendiente'
      ),
      (
        ${invitaciones.pLim3}::uuid, ${negocios.lim}::uuid, null,
        ${usuarios.userLim3.email}, 'staff', 'Invitado Lim 3', false, false,
        'pendiente'
      )
  `;

  // Gar: Gratis con el dueño ocupando el único cupo y una invitación pendiente.
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values
      (
        ${miembros.ownerGar}::uuid, ${negocios.gar}::uuid,
        ${usuarios.ownerGar.id}::uuid, ${usuarios.ownerGar.email}, 'owner',
        'Dueño Gar', true, true, 'aceptada'
      ),
      (
        ${invitaciones.pGar}::uuid, ${negocios.gar}::uuid, null,
        ${usuarios.userGar.email}, 'staff', 'Invitado Gar', true, false,
        'pendiente'
      )
  `;

  // Bas: Básico con 2 profesionales activos (tope del plan).
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values
      (
        ${miembros.ownerBas}::uuid, ${negocios.bas}::uuid,
        ${usuarios.ownerBas.id}::uuid, ${usuarios.ownerBas.email}, 'owner',
        'Dueño Bas', true, true, 'aceptada'
      ),
      (
        ${miembros.staffBas}::uuid, ${negocios.bas}::uuid,
        ${usuarios.staffBas.id}::uuid, ${usuarios.staffBas.email}, 'staff',
        'Staff Bas', true, true, 'aceptada'
      ),
      (
        ${invitaciones.pBas}::uuid, ${negocios.bas}::uuid, null,
        ${usuarios.userBas.email}, 'staff', 'Invitado Bas', true, false,
        'pendiente'
      )
  `;

  // Conc: Pro para aceptar la misma invitación en paralelo.
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values
      (
        ${miembros.ownerConc}::uuid, ${negocios.conc}::uuid,
        ${usuarios.ownerConc.id}::uuid, ${usuarios.ownerConc.email}, 'owner',
        'Dueño Conc', false, true, 'aceptada'
      ),
      (
        ${invitaciones.pConc}::uuid, ${negocios.conc}::uuid, null,
        ${usuarios.userConc.email}, 'staff', 'Invitado Conc', false, false,
        'pendiente'
      )
  `;

  // Pro8: Pro con 8 profesionales activos (dueño + 7 staff) y una invitación.
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values (
      ${miembros.ownerPro8}::uuid, ${negocios.pro8}::uuid,
      ${usuarios.ownerPro8.id}::uuid, ${usuarios.ownerPro8.email}, 'owner',
      'Dueño Pro8', true, true, 'aceptada'
    )
  `;
  for (const [indice, usuario] of staffPro8.entries()) {
    await sqlMig()`
      insert into public.members (
        business_id, user_id, rol, nombre, es_atendible, activo,
        estado_invitacion
      )
      values (
        ${negocios.pro8}::uuid, ${usuario.id}::uuid, 'staff',
        ${`Staff Pro ${indice}`}, true, true, 'aceptada'
      )
    `;
  }
  await sqlMig()`
    insert into public.members (
      id, business_id, user_id, correo, rol, nombre, es_atendible, activo,
      estado_invitacion
    )
    values (
      ${invitaciones.pPro}::uuid, ${negocios.pro8}::uuid, null,
      ${usuarios.userPro9.email}, 'staff', 'Invitado Pro 9', true, false,
      'pendiente'
    )
  `;

  listo = true;
});

afterAll(async () => {
  if (!sqlMigracion || !listo) {
    return;
  }
  try {
    await sqlMig()`
      delete from public.appointment_tokens
      where business_id = any(${todosLosNegocios}::uuid[])
    `;
    await sqlMig()`
      delete from public.reminders
      where business_id = any(${todosLosNegocios}::uuid[])
    `;
    await sqlMig()`
      delete from public.appointments
      where business_id = any(${todosLosNegocios}::uuid[])
    `;
    await sqlMig()`
      delete from public.member_services
      where business_id = any(${todosLosNegocios}::uuid[])
    `;
    await sqlMig()`
      delete from public.customers
      where business_id = any(${todosLosNegocios}::uuid[])
    `;
    await sqlMig()`
      delete from public.services
      where business_id = any(${todosLosNegocios}::uuid[])
    `;
    await sqlMig()`
      delete from public.subscriptions
      where business_id = any(${todosLosNegocios}::uuid[])
    `;
    await sqlMig()`
      delete from public.members
      where business_id = any(${todosLosNegocios}::uuid[])
         or user_id = any(${todosLosUsuarios}::uuid[])
    `;
    await sqlMig()`
      delete from public.businesses
      where id = any(${todosLosNegocios}::uuid[])
    `;
    await sqlMig()`
      delete from auth.users
      where id = any(${todosLosUsuarios}::uuid[])
    `;
  } finally {
    await sqlMigracion.end();
    sqlMigracion = undefined;
  }
});

describe("límite de profesionales por plan", () => {
  it("la función SQL devuelve 1 para Gratis, 2 para Básico y 8 para Pro", async () => {
    const filas = await sqlMig()<{ plan: string; limite: number | null }[]>`
      select plan, private.limite_profesionales_plan(plan) as limite
      from unnest(array['gratis', 'basico', 'pro', 'platino']) as plan
    `;
    expect(
      Object.fromEntries(filas.map((fila) => [fila.plan, fila.limite])),
    ).toEqual({ gratis: 1, basico: 2, pro: 8, platino: null });
  });

  it("Gratis no permite invitar ni activar otro profesional; Básico se detiene en 2", async () => {
    const resultadoGratis = await conUsuario(usuarios.ownerG.id, async (db) => {
      const derechos = await obtenerDerechos(db, negocios.g);
      const invitacion = await crearInvitacionPendienteEnBd(
        db,
        negocios.g,
        derechos,
        { nombre: "Nueva Persona", correo: `nueva-g-${runId}@ejemplo.test` },
      );
      const activar = await actualizarMiembroEnBd(db, negocios.g, derechos, {
        id: miembros.staffG,
        nombre: "Staff G",
        activo: true,
        esAtendible: true,
        serviceIds: [],
      });
      return { derechos, invitacion, activar };
    });

    expect(resultadoGratis.derechos.maxProfesionales).toBe(1);
    expect(resultadoGratis.invitacion).toEqual({
      tipo: "limite",
      plan: "gratis",
      maxProfesionales: 1,
    });
    expect(resultadoGratis.activar).toEqual({
      tipo: "limite",
      plan: "gratis",
      maxProfesionales: 1,
    });

    const resultadoBasico = await conUsuario(
      usuarios.ownerBas.id,
      async (db) => {
        const derechos = await obtenerDerechos(db, negocios.bas);
        const invitacion = await crearInvitacionPendienteEnBd(
          db,
          negocios.bas,
          derechos,
          { nombre: "Otra Persona", correo: `nueva-bas-${runId}@ejemplo.test` },
        );
        return { derechos, invitacion };
      },
    );
    expect(resultadoBasico.derechos.maxProfesionales).toBe(2);
    expect(resultadoBasico.invitacion).toEqual({
      tipo: "limite",
      plan: "basico",
      maxProfesionales: 2,
    });

    // Sin superar el límite: liberar el cupo del dueño permite activar al staff.
    const liberado = await conUsuario(usuarios.ownerG.id, async (db) => {
      const derechos = await obtenerDerechos(db, negocios.g);
      const sinCupo = await actualizarMiembroEnBd(db, negocios.g, derechos, {
        id: miembros.ownerG,
        nombre: "Dueño G",
        activo: true,
        esAtendible: false,
        serviceIds: [],
      });
      const staff = await actualizarMiembroEnBd(db, negocios.g, derechos, {
        id: miembros.staffG,
        nombre: "Staff G",
        activo: true,
        esAtendible: true,
        serviceIds: [],
      });
      const lista = await listarMiembrosDeNegocio(db, negocios.g);
      const altaNueva = await crearInvitacionPendienteEnBd(
        db,
        negocios.g,
        derechos,
        { nombre: "Otra Más", correo: `otra-g-${runId}@ejemplo.test` },
      );
      return { sinCupo, staff, lista, altaNueva };
    });

    expect(liberado.sinCupo.tipo).toBe("ok");
    expect(liberado.staff.tipo).toBe("ok");
    expect(contarProfesionales(liberado.lista)).toBe(1);
    expect(liberado.altaNueva).toEqual({
      tipo: "limite",
      plan: "gratis",
      maxProfesionales: 1,
    });
  });
});

describe("RLS del equipo y datos ajenos", () => {
  it("staff no lee clientes, suscripción, agenda ajena ni configuración y no gestiona el equipo", async () => {
    const lecturaStaff = await conUsuario(usuarios.staffA.id, async (db) => {
      const clientes = await consultar<{ id: string }>(
        db,
        sql`select id from public.customers`,
      );
      const suscripciones = await consultar<{ business_id: string }>(
        db,
        sql`select business_id from public.subscriptions`,
      );
      const miembrosVisibles = await consultar<{ id: string }>(
        db,
        sql`select id from public.members`,
      );
      const asignaciones = await consultar<{
        member_id: string;
        service_id: string;
      }>(db, sql`select member_id, service_id from public.member_services`);
      const citasVisibles = await consultar<{ id: string }>(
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
      const negociosVisibles = await consultar<{
        id: string;
        nombre: string;
      }>(db, sql`select id, nombre from public.businesses`);

      const negocioActualizado = await consultar<{ id: string }>(
        db,
        sql`
          update public.businesses
          set nombre = 'Configuración hackeada'
          where id = ${negocios.a}::uuid
          returning id
        `,
      );
      const miembroAjenoActualizado = await consultar<{ id: string }>(
        db,
        sql`
          update public.members
          set nombre = 'Hackeado'
          where id = ${miembros.staffA2}::uuid
          returning id
        `,
      );
      const propioActualizado = await consultar<{ id: string }>(
        db,
        sql`
          update public.members
          set es_atendible = true
          where id = ${miembros.staffA}::uuid
          returning id
        `,
      );
      const pendienteEliminado = await consultar<{ id: string }>(
        db,
        sql`
          delete from public.members
          where id = ${miembros.pendingA}::uuid
          returning id
        `,
      );

      return {
        clientes,
        suscripciones,
        miembrosVisibles,
        asignaciones,
        citasVisibles,
        recordatorios,
        tokens,
        negociosVisibles,
        negocioActualizado,
        miembroAjenoActualizado,
        propioActualizado,
        pendienteEliminado,
      };
    });

    expect(lecturaStaff.clientes).toEqual([]);
    expect(lecturaStaff.suscripciones).toEqual([]);
    expect(lecturaStaff.miembrosVisibles).toEqual([{ id: miembros.staffA }]);
    expect(lecturaStaff.asignaciones).toEqual([
      { member_id: miembros.staffA, service_id: servicios.a },
    ]);
    expect(lecturaStaff.citasVisibles).toEqual([{ id: citas.staffA }]);
    expect(lecturaStaff.recordatorios).toEqual([]);
    expect(lecturaStaff.tokens).toEqual([]);
    expect(lecturaStaff.negociosVisibles).toEqual([
      { id: negocios.a, nombre: `Equipo a ${runId}` },
    ]);
    expect(lecturaStaff.negocioActualizado).toEqual([]);
    expect(lecturaStaff.miembroAjenoActualizado).toEqual([]);
    expect(lecturaStaff.propioActualizado).toEqual([]);
    expect(lecturaStaff.pendienteEliminado).toEqual([]);

    // El staff tampoco puede insertar miembros/invitaciones en su negocio.
    await esperarCodigoError(
      conUsuario(usuarios.staffA.id, (db) =>
        consultar(
          db,
          sql`
            insert into public.members (
              business_id, rol, nombre, es_atendible, activo, estado_invitacion
            )
            values (
              ${negocios.a}::uuid, 'staff', 'Intruso', true, false, 'pendiente'
            )
          `,
        ),
      ),
      "42501",
    );

    const intentoInvitacion = await errorDe(
      conUsuario(usuarios.staffA.id, async (db) => {
        const derechos = derivarDerechos("basico");
        return crearInvitacionPendienteEnBd(db, negocios.a, derechos, {
          nombre: "Intruso",
          correo: `intruso-staff-${runId}@ejemplo.test`,
        });
      }),
    );
    expect(intentoInvitacion.code).toBe("42501");

    const intentoActualizar = await conUsuario(usuarios.staffA.id, (db) =>
      actualizarMiembroEnBd(db, negocios.a, derivarDerechos("basico"), {
        id: miembros.staffA,
        nombre: "Hackeado",
        activo: true,
        esAtendible: true,
        serviceIds: [],
      }),
    );
    expect(intentoActualizar).toEqual({ tipo: "no_encontrado" });

    const intentoCancelar = await conUsuario(usuarios.staffA.id, (db) =>
      eliminarInvitacionPendienteEnBd(db, negocios.a, miembros.pendingA),
    );
    expect(intentoCancelar).toBe(false);

    // Los datos siguen intactos y el dueño sí ve clientes, citas y recordatorios.
    const comoDueno = await conUsuario(usuarios.ownerA.id, async (db) => {
      const clientes = await consultar<{ id: string }>(
        db,
        sql`select id from public.customers`,
      );
      const citasVisibles = await consultar<{ id: string }>(
        db,
        sql`select id from public.appointments order by inicio`,
      );
      const recordatorios = await consultar<{ id: string }>(
        db,
        sql`select id from public.reminders`,
      );
      const tokens = await consultar<{ id: string }>(
        db,
        sql`select id from public.appointment_tokens`,
      );
      return { clientes, citasVisibles, recordatorios, tokens };
    });
    expect(comoDueno.clientes).toEqual([{ id: clientes.a }]);
    expect(comoDueno.citasVisibles.map((cita) => cita.id).sort()).toEqual(
      [citas.staffA, citas.staffA2].sort(),
    );
    expect(comoDueno.recordatorios).toHaveLength(1);
    expect(comoDueno.tokens).toHaveLength(1);

    const [negocioPersistido] = await sqlMig()<{ nombre: string }[]>`
      select nombre from public.businesses where id = ${negocios.a}::uuid
    `;
    expect(negocioPersistido.nombre).toBe(`Equipo a ${runId}`);
    const [memberPersistido] = await sqlMig()<
      { nombre: string; es_atendible: boolean }[]
    >`
      select nombre, es_atendible from public.members
      where id = ${miembros.staffA}::uuid
    `;
    expect(memberPersistido).toEqual({
      nombre: "Staff A",
      es_atendible: false,
    });
  });

  it("el negocio B no lee ni modifica miembros, servicios, clientes, citas ni config de A", async () => {
    const resultado = await conUsuario(usuarios.ownerB.id, async (db) => {
      const negociosVisibles = await consultar<{ id: string }>(
        db,
        sql`select id from public.businesses`,
      );
      const miembrosVisibles = await consultar<{ id: string }>(
        db,
        sql`select id from public.members`,
      );
      const serviciosVisibles = await consultar<{ id: string }>(
        db,
        sql`select id from public.services`,
      );
      const clientesVisibles = await consultar<{ id: string }>(
        db,
        sql`select id from public.customers`,
      );
      const citasVisibles = await consultar<{ id: string }>(
        db,
        sql`select id from public.appointments`,
      );
      const miembroActualizado = await consultar<{ id: string }>(
        db,
        sql`
          update public.members
          set nombre = 'Hackeado desde B'
          where id = ${miembros.staffA}::uuid
          returning id
        `,
      );
      const miembroEliminado = await consultar<{ id: string }>(
        db,
        sql`
          delete from public.members
          where id = ${miembros.pendingA}::uuid
          returning id
        `,
      );
      const servicioActualizado = await consultar<{ id: string }>(
        db,
        sql`
          update public.services
          set nombre = 'Hackeado'
          where id = ${servicios.a}::uuid
          returning id
        `,
      );
      const clienteActualizado = await consultar<{ id: string }>(
        db,
        sql`
          update public.customers
          set nombre = 'Hackeado'
          where id = ${clientes.a}::uuid
          returning id
        `,
      );
      const citaActualizada = await consultar<{ id: string }>(
        db,
        sql`
          update public.appointments
          set estado = 'cancelada'
          where id = ${citas.staffA}::uuid
          returning id
        `,
      );
      const negocioActualizado = await consultar<{ id: string }>(
        db,
        sql`
          update public.businesses
          set nombre = 'Hackeado'
          where id = ${negocios.a}::uuid
          returning id
        `,
      );
      return {
        negociosVisibles,
        miembrosVisibles,
        serviciosVisibles,
        clientesVisibles,
        citasVisibles,
        miembroActualizado,
        miembroEliminado,
        servicioActualizado,
        clienteActualizado,
        citaActualizada,
        negocioActualizado,
      };
    });

    expect(resultado.negociosVisibles).toEqual([{ id: negocios.b }]);
    expect(resultado.miembrosVisibles).toEqual([{ id: miembros.ownerB }]);
    expect(resultado.serviciosVisibles).toEqual([]);
    expect(resultado.clientesVisibles).toEqual([]);
    expect(resultado.citasVisibles).toEqual([]);
    expect(resultado.miembroActualizado).toEqual([]);
    expect(resultado.miembroEliminado).toEqual([]);
    expect(resultado.servicioActualizado).toEqual([]);
    expect(resultado.clienteActualizado).toEqual([]);
    expect(resultado.citaActualizada).toEqual([]);
    expect(resultado.negocioActualizado).toEqual([]);

    const intentoInvitacionAjena = await errorDe(
      conUsuario(usuarios.ownerB.id, async (db) => {
        const derechos = derivarDerechos("pro");
        return crearInvitacionPendienteEnBd(db, negocios.a, derechos, {
          nombre: "Intruso B",
          correo: `intruso-b-${runId}@ejemplo.test`,
        });
      }),
    );
    expect(intentoInvitacionAjena.code).toBe("42501");

    const intentoActualizarAjena = await conUsuario(usuarios.ownerB.id, (db) =>
      actualizarMiembroEnBd(db, negocios.a, derivarDerechos("pro"), {
        id: miembros.staffA,
        nombre: "Hackeado",
        activo: false,
        esAtendible: false,
        serviceIds: [],
      }),
    );
    expect(intentoActualizarAjena).toEqual({ tipo: "no_encontrado" });

    const [staffA] = await sqlMig()<{ nombre: string }[]>`
      select nombre from public.members where id = ${miembros.staffA}::uuid
    `;
    expect(staffA.nombre).toBe("Staff A");
  });
});

describe("gestión de invitaciones y miembros", () => {
  it("el dueño invita, evita duplicados, cancela pendientes y actualiza miembros con servicios", async () => {
    const invitacionCreada = await conUsuario(
      usuarios.ownerE.id,
      async (db) => {
        const derechos = await obtenerDerechos(db, negocios.e);
        const creada = await crearInvitacionPendienteEnBd(
          db,
          negocios.e,
          derechos,
          {
            nombre: "Persona Nueva",
            correo: `persona-nueva-${runId}@ejemplo.test`,
          },
        );
        const duplicada = await crearInvitacionPendienteEnBd(
          db,
          negocios.e,
          derechos,
          {
            nombre: "Persona Nueva",
            correo: `persona-nueva-${runId}@ejemplo.test`,
          },
        );
        return { creada, duplicada };
      },
    );

    expect(invitacionCreada.creada.tipo).toBe("ok");
    if (invitacionCreada.creada.tipo !== "ok") {
      throw new Error("La invitación debió crearse.");
    }
    const nuevaInvitacion = invitacionCreada.creada.miembro;
    expect(nuevaInvitacion).toMatchObject({
      nombre: "Persona Nueva",
      correo: `persona-nueva-${runId}@ejemplo.test`,
      rol: "staff",
      esAtendible: true,
      activo: false,
      estadoInvitacion: "pendiente",
      userId: null,
      servicioIds: [],
    });
    expect(invitacionCreada.duplicada).toEqual({ tipo: "correo_duplicado" });

    const cancelacion = await conUsuario(usuarios.ownerE.id, async (db) => {
      const primera = await eliminarInvitacionPendienteEnBd(
        db,
        negocios.e,
        nuevaInvitacion.id,
      );
      const segunda = await eliminarInvitacionPendienteEnBd(
        db,
        negocios.e,
        nuevaInvitacion.id,
      );
      const aceptado = await eliminarInvitacionPendienteEnBd(
        db,
        negocios.e,
        miembros.staffE,
      );
      return { primera, segunda, aceptado };
    });
    expect(cancelacion).toEqual({
      primera: true,
      segunda: false,
      aceptado: false,
    });

    const actualizaciones = await conUsuario(usuarios.ownerE.id, async (db) => {
      const derechos = await obtenerDerechos(db, negocios.e);
      const actualizado = await actualizarMiembroEnBd(
        db,
        negocios.e,
        derechos,
        {
          id: miembros.staffE,
          nombre: "Staff E actualizado",
          activo: true,
          esAtendible: false,
          serviceIds: [servicios.e2, servicios.e1],
        },
      );
      const servicioAjeno = await actualizarMiembroEnBd(
        db,
        negocios.e,
        derechos,
        {
          id: miembros.staffE,
          nombre: "No debe guardarse",
          activo: true,
          esAtendible: false,
          serviceIds: [servicios.a],
        },
      );
      const duenoInactivo = await actualizarMiembroEnBd(
        db,
        negocios.e,
        derechos,
        {
          id: miembros.ownerE,
          nombre: "Dueño E",
          activo: false,
          esAtendible: true,
          serviceIds: [],
        },
      );
      const inexistente = await actualizarMiembroEnBd(
        db,
        negocios.e,
        derechos,
        {
          id: randomUUID(),
          nombre: "Nadie",
          activo: true,
          esAtendible: false,
          serviceIds: [],
        },
      );
      const pendienteCreada = await crearInvitacionPendienteEnBd(
        db,
        negocios.e,
        derechos,
        {
          nombre: "Pendiente E",
          correo: `pendiente-e-${runId}@ejemplo.test`,
        },
      );
      const pendienteEditada =
        pendienteCreada.tipo === "ok"
          ? await actualizarMiembroEnBd(db, negocios.e, derechos, {
              id: pendienteCreada.miembro.id,
              nombre: "Pendiente E",
              activo: true,
              esAtendible: false,
              serviceIds: [],
            })
          : null;
      const lista = await listarMiembrosDeNegocio(db, negocios.e);
      return {
        actualizado,
        servicioAjeno,
        duenoInactivo,
        inexistente,
        pendienteEditada,
        lista,
      };
    });

    expect(actualizaciones.actualizado.tipo).toBe("ok");
    if (actualizaciones.actualizado.tipo === "ok") {
      expect(actualizaciones.actualizado.miembro).toMatchObject({
        id: miembros.staffE,
        nombre: "Staff E actualizado",
        activo: true,
        esAtendible: false,
      });
      expect(
        [...actualizaciones.actualizado.miembro.servicioIds].sort(),
      ).toEqual([servicios.e1, servicios.e2].sort());
    }
    expect(actualizaciones.servicioAjeno).toEqual({
      tipo: "servicios_invalidos",
    });
    expect(actualizaciones.duenoInactivo).toEqual({
      tipo: "dueno_no_desactivable",
    });
    expect(actualizaciones.inexistente).toEqual({ tipo: "no_encontrado" });
    expect(actualizaciones.pendienteEditada).toEqual({ tipo: "pendiente" });

    const staffListado = actualizaciones.lista.find(
      (miembro) => miembro.id === miembros.staffE,
    );
    expect(staffListado).toMatchObject({
      nombre: "Staff E actualizado",
      esAtendible: false,
    });
    expect([...(staffListado?.servicioIds ?? [])].sort()).toEqual(
      [servicios.e1, servicios.e2].sort(),
    );

    const [asignaciones] = await sqlMig()<{ total: number }[]>`
      select count(*)::int as total
      from public.member_services
      where member_id = ${miembros.staffE}::uuid
    `;
    expect(asignaciones.total).toBe(2);

    // El staff no puede actualizar a otro miembro ni invitar aunque llame al repositorio.
    // Cada operación va en su propia transacción: postgres.js revierte y relanza
    // cualquier error de una sentencia de la transacción aunque se capture dentro.
    const staffIntenta = await conUsuario(usuarios.staffE.id, (db) =>
      actualizarMiembroEnBd(db, negocios.e, derivarDerechos("pro"), {
        id: miembros.staffE,
        nombre: "Hackeado por staff",
        activo: true,
        esAtendible: true,
        serviceIds: [],
      }),
    );
    const staffIntentaInvitar = await errorDe(
      conUsuario(usuarios.staffE.id, (db) =>
        crearInvitacionPendienteEnBd(db, negocios.e, derivarDerechos("pro"), {
          nombre: "Intruso",
          correo: `intruso-e-${runId}@ejemplo.test`,
        }),
      ),
    );
    expect(staffIntenta).toEqual({ tipo: "no_encontrado" });
    expect(staffIntentaInvitar.code).toBe("42501");

    const [staffPersistido] = await sqlMig()<
      { nombre: string; es_atendible: boolean }[]
    >`
      select nombre, es_atendible from public.members
      where id = ${miembros.staffE}::uuid
    `;
    expect(staffPersistido).toEqual({
      nombre: "Staff E actualizado",
      es_atendible: false,
    });
  });
});

describe("aceptación de invitaciones", () => {
  it("lista solo las invitaciones pendientes del correo autenticado", async () => {
    const deInvitada = await conUsuario(usuarios.invitee1.id, (db) =>
      listarInvitacionesPendientesEnBd(db),
    );
    expect(deInvitada).toHaveLength(1);
    expect(deInvitada[0]).toMatchObject({
      memberId: invitaciones.inv1,
      negocioNombre: `Equipo inv ${runId}`,
      rol: "staff",
    });
    expect(deInvitada[0].creadoEn).toBeInstanceOf(Date);

    const deOwnerB = await conUsuario(usuarios.ownerB.id, (db) =>
      listarInvitacionesPendientesEnBd(db),
    );
    expect(deOwnerB.map((invitacion) => invitacion.memberId)).toEqual([
      invitaciones.inv2,
    ]);

    const sinPendientes = await conUsuario(usuarios.staffA.id, (db) =>
      listarInvitacionesPendientesEnBd(db),
    );
    expect(sinPendientes).toEqual([]);
  });

  it("acepta una invitación, vincula la cuenta y no permite reutilizarla ni con otro correo", async () => {
    // Un correo ajeno no puede aceptar una invitación que no es suya.
    const ajena = await errorDe(
      conUsuario(usuarios.staffA.id, (db) =>
        aceptarInvitacionEnBd(db, invitaciones.inv1),
      ),
    );
    expect(ajena).toMatchObject({
      code: "P0001",
      message: "invitacion_invalida",
    });

    const aceptada = await conUsuario(usuarios.invitee1.id, (db) =>
      aceptarInvitacionEnBd(db, invitaciones.inv1),
    );
    expect(aceptada).toBe(negocios.inv);

    const [fila] = await sqlMig()<
      {
        user_id: string | null;
        estado_invitacion: string;
        activo: boolean;
      }[]
    >`
      select user_id, estado_invitacion, activo
      from public.members
      where id = ${invitaciones.inv1}::uuid
    `;
    expect(fila).toEqual({
      user_id: usuarios.invitee1.id,
      estado_invitacion: "aceptada",
      activo: true,
    });

    const pendientesDespues = await conUsuario(usuarios.invitee1.id, (db) =>
      listarInvitacionesPendientesEnBd(db),
    );
    expect(pendientesDespues).toEqual([]);

    const repetida = await errorDe(
      conUsuario(usuarios.invitee1.id, (db) =>
        aceptarInvitacionEnBd(db, invitaciones.inv1),
      ),
    );
    expect(repetida).toMatchObject({
      code: "P0001",
      message: "invitacion_invalida",
    });

    const conOtroCorreo = await errorDe(
      conUsuario(usuarios.invitee1.id, (db) =>
        aceptarInvitacionEnBd(db, invitaciones.inv2),
      ),
    );
    expect(conOtroCorreo).toMatchObject({
      code: "P0001",
      message: "invitacion_invalida",
    });

    const inexistente = await errorDe(
      conUsuario(usuarios.invitee1.id, (db) =>
        aceptarInvitacionEnBd(db, randomUUID()),
      ),
    );
    expect(inexistente).toMatchObject({
      code: "P0001",
      message: "invitacion_invalida",
    });
  });

  it("rechaza aceptar si la cuenta ya tiene negocio activo o ya está vinculada al equipo", async () => {
    const yaTieneNegocio = await errorDe(
      conUsuario(usuarios.ownerB.id, (db) =>
        aceptarInvitacionEnBd(db, invitaciones.inv2),
      ),
    );
    expect(yaTieneNegocio).toMatchObject({
      code: "P0001",
      message: "ya_tiene_negocio",
    });

    const [inv2] = await sqlMig()<
      { user_id: string | null; activo: boolean; estado_invitacion: string }[]
    >`
      select user_id, activo, estado_invitacion
      from public.members
      where id = ${invitaciones.inv2}::uuid
    `;
    expect(inv2).toEqual({
      user_id: null,
      activo: false,
      estado_invitacion: "pendiente",
    });

    const yaPertenece = await errorDe(
      conUsuario(usuarios.userInactivo.id, (db) =>
        aceptarInvitacionEnBd(db, invitaciones.invInactivo),
      ),
    );
    expect(yaPertenece).toMatchObject({
      code: "P0001",
      message: "ya_pertenece_equipo",
    });

    const [invInactivo] = await sqlMig()<
      { user_id: string | null; activo: boolean; estado_invitacion: string }[]
    >`
      select user_id, activo, estado_invitacion
      from public.members
      where id = ${invitaciones.invInactivo}::uuid
    `;
    expect(invInactivo).toEqual({
      user_id: null,
      activo: false,
      estado_invitacion: "pendiente",
    });
  });

  it("aplica el límite al aceptar: Gratis con dueño atendible, Básico 2 y Pro 8", async () => {
    const gratisLleno = await errorDe(
      conUsuario(usuarios.userGar.id, (db) =>
        aceptarInvitacionEnBd(db, invitaciones.pGar),
      ),
    );
    expect(gratisLleno).toMatchObject({
      code: "P0001",
      message: "limite_profesionales",
    });

    const basicoLleno = await errorDe(
      conUsuario(usuarios.userBas.id, (db) =>
        aceptarInvitacionEnBd(db, invitaciones.pBas),
      ),
    );
    expect(basicoLleno).toMatchObject({
      code: "P0001",
      message: "limite_profesionales",
    });

    const proLleno = await errorDe(
      conUsuario(usuarios.userPro9.id, (db) =>
        aceptarInvitacionEnBd(db, invitaciones.pPro),
      ),
    );
    expect(proLleno).toMatchObject({
      code: "P0001",
      message: "limite_profesionales",
    });

    const pendientes = await sqlMig()<{ cantidad: number }[]>`
      select count(*)::int as cantidad
      from public.members
      where id = any(array[
        ${invitaciones.pGar}::uuid,
        ${invitaciones.pBas}::uuid,
        ${invitaciones.pPro}::uuid
      ])
        and user_id is null
        and activo = false
        and estado_invitacion = 'pendiente'
    `;
    expect(pendientes[0].cantidad).toBe(3);

    // Un miembro pendiente no ocupaba cupo (la RPC vuelve a contar al aceptar).
    const [profesionalesPro] = await sqlMig()<{ total: number }[]>`
      select count(*)::int as total
      from public.members
      where business_id = ${negocios.pro8}::uuid
        and user_id is not null
        and estado_invitacion = 'aceptada'
        and activo = true
        and es_atendible = true
    `;
    expect(profesionalesPro.total).toBe(8);
  });

  it("serializa aceptaciones concurrentes sobre el cupo Gratis y la misma invitación", async () => {
    const runtimeUrl = process.env.DATABASE_URL;
    if (!runtimeUrl) {
      throw new Error("Falta DATABASE_URL para la prueba de concurrencia.");
    }
    const conexiones = Array.from({ length: 4 }, () =>
      postgres(runtimeUrl, { max: 1, prepare: false, ssl: "require" }),
    );

    const aceptar = (
      cliente: Sql,
      usuarioId: string,
      memberId: string,
    ): Promise<string> =>
      cliente.begin(async (tx) => {
        await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: usuarioId })}, true)`;
        await tx.unsafe("set local role authenticated");
        const filas = await tx<{ negocio_id: string }[]>`
          select public.aceptar_invitacion(${memberId}::uuid) as negocio_id
        `;
        return filas[0].negocio_id;
      });

    try {
      // Dos cuentas distintas intentan ocupar el único cupo Gratis a la vez.
      const cupo = await Promise.allSettled([
        aceptar(conexiones[0], usuarios.userLim1.id, invitaciones.pLim1),
        aceptar(conexiones[1], usuarios.userLim2.id, invitaciones.pLim2),
      ]);
      const ganadoras = cupo.filter(
        (resultado): resultado is PromiseFulfilledResult<string> =>
          resultado.status === "fulfilled",
      );
      const perdedoras = cupo.filter(
        (resultado): resultado is PromiseRejectedResult =>
          resultado.status === "rejected",
      );
      expect(ganadoras).toHaveLength(1);
      expect(ganadoras[0].value).toBe(negocios.lim);
      expect(perdedoras).toHaveLength(1);
      expect(leerErrorBd(perdedoras[0].reason)).toMatchObject({
        code: "P0001",
        message: "limite_profesionales",
      });

      const [cupoOcupado] = await sqlMig()<{ total: number }[]>`
        select count(*)::int as total
        from public.members
        where business_id = ${negocios.lim}::uuid
          and user_id is not null
          and estado_invitacion = 'aceptada'
          and activo = true
          and es_atendible = true
      `;
      expect(cupoOcupado.total).toBe(1);

      // Una invitación no atendible sí cabe aunque el cupo de profesionales esté lleno.
      const noAtendible = await conUsuario(usuarios.userLim3.id, (db) =>
        aceptarInvitacionEnBd(db, invitaciones.pLim3),
      );
      expect(noAtendible).toBe(negocios.lim);
      const [cupoTrasNoAtendible] = await sqlMig()<{ total: number }[]>`
        select count(*)::int as total
        from public.members
        where business_id = ${negocios.lim}::uuid
          and user_id is not null
          and estado_invitacion = 'aceptada'
          and activo = true
          and es_atendible = true
      `;
      expect(cupoTrasNoAtendible.total).toBe(1);

      // La misma cuenta aceptando la misma invitación dos veces en paralelo:
      // exactamente una gana y la otra recibe invitacion_invalida.
      const misma = await Promise.allSettled([
        aceptar(conexiones[2], usuarios.userConc.id, invitaciones.pConc),
        aceptar(conexiones[3], usuarios.userConc.id, invitaciones.pConc),
      ]);
      const exitosas = misma.filter(
        (resultado): resultado is PromiseFulfilledResult<string> =>
          resultado.status === "fulfilled",
      );
      const fallidas = misma.filter(
        (resultado): resultado is PromiseRejectedResult =>
          resultado.status === "rejected",
      );
      expect(exitosas).toHaveLength(1);
      expect(exitosas[0].value).toBe(negocios.conc);
      expect(fallidas).toHaveLength(1);
      expect(leerErrorBd(fallidas[0].reason)).toMatchObject({
        code: "P0001",
        message: "invitacion_invalida",
      });

      const [filaConc] = await sqlMig()<
        { user_id: string | null; estado_invitacion: string; activo: boolean }[]
      >`
        select user_id, estado_invitacion, activo
        from public.members
        where id = ${invitaciones.pConc}::uuid
      `;
      expect(filaConc).toEqual({
        user_id: usuarios.userConc.id,
        estado_invitacion: "aceptada",
        activo: true,
      });
    } finally {
      await Promise.all(conexiones.map((conexion) => conexion.end()));
    }
  });

  it("solo authenticated ejecuta las RPC y están definidas con SECURITY DEFINER y search_path fijo", async () => {
    const funciones = await sqlMig()<
      {
        proname: string;
        prosecdef: boolean;
        proconfig: string[] | null;
      }[]
    >`
      select p.proname, p.prosecdef, p.proconfig
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where (n.nspname = 'public' and p.proname in (
        'listar_invitaciones_pendientes', 'aceptar_invitacion'
      ))
        or (n.nspname = 'private' and p.proname = 'limite_profesionales_plan')
      order by p.proname
    `;
    const porNombre = Object.fromEntries(
      funciones.map((funcion) => [funcion.proname, funcion]),
    );
    expect(Object.keys(porNombre).sort()).toEqual([
      "aceptar_invitacion",
      "limite_profesionales_plan",
      "listar_invitaciones_pendientes",
    ]);
    expect(porNombre.aceptar_invitacion?.prosecdef).toBe(true);
    expect(porNombre.listar_invitaciones_pendientes?.prosecdef).toBe(true);
    expect(porNombre.limite_profesionales_plan?.prosecdef).toBe(false);
    for (const funcion of funciones) {
      expect(funcion.proconfig ?? []).toEqual(
        expect.arrayContaining([expect.stringMatching(/^search_path=/)]),
      );
    }

    const privilegios = await sqlMig()<
      {
        funcion: string;
        authenticated: boolean;
        anon: boolean;
        app_runtime: boolean;
      }[]
    >`
      select
        f as funcion,
        has_function_privilege('authenticated', f, 'EXECUTE') as authenticated,
        has_function_privilege('anon', f, 'EXECUTE') as anon,
        has_function_privilege('app_runtime', f, 'EXECUTE') as app_runtime
      from unnest(array[
        'public.listar_invitaciones_pendientes()',
        'public.aceptar_invitacion(uuid)',
        'private.limite_profesionales_plan(text)'
      ]) as f
    `;
    expect(
      Object.fromEntries(
        privilegios.map((fila) => [
          fila.funcion,
          {
            authenticated: fila.authenticated,
            anon: fila.anon,
            app_runtime: fila.app_runtime,
          },
        ]),
      ),
    ).toEqual({
      "public.listar_invitaciones_pendientes()": {
        authenticated: true,
        anon: false,
        app_runtime: false,
      },
      "public.aceptar_invitacion(uuid)": {
        authenticated: true,
        anon: false,
        app_runtime: false,
      },
      "private.limite_profesionales_plan(text)": {
        authenticated: false,
        anon: false,
        app_runtime: false,
      },
    });

    // anon no puede ejecutar las RPC.
    const errorAnonListar = await errorDe(
      conAnonimo((db) =>
        db.execute(sql`select * from public.listar_invitaciones_pendientes()`),
      ),
    );
    expect(errorAnonListar.code).toBe("42501");
    const errorAnonAceptar = await errorDe(
      conAnonimo((db) =>
        db.execute(
          sql`select public.aceptar_invitacion(${invitaciones.pGar}::uuid)`,
        ),
      ),
    );
    expect(errorAnonAceptar.code).toBe("42501");

    // app_runtime directo (sin SET ROLE) tampoco tiene EXECUTE.
    const runtime = obtenerSqlRuntime();
    const errorRuntimeListar = await errorDe(
      runtime`select * from public.listar_invitaciones_pendientes()`,
    );
    expect(errorRuntimeListar.code).toBe("42501");
    const errorRuntimeAceptar = await errorDe(
      runtime`select public.aceptar_invitacion(${invitaciones.pGar}::uuid)`,
    );
    expect(errorRuntimeAceptar.code).toBe("42501");

    // authenticated sin auth.uid(): listar no devuelve nada; aceptar falla (28000).
    const listaSinUsuario = await runtime.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', '{}', true)`;
      await tx.unsafe("set local role authenticated");
      return tx`select * from public.listar_invitaciones_pendientes()`;
    });
    expect(Array.from(listaSinUsuario)).toEqual([]);

    const errorSinUsuarioAceptar = await errorDe(
      runtime.begin(async (tx) => {
        await tx`select set_config('request.jwt.claims', '{}', true)`;
        await tx.unsafe("set local role authenticated");
        await tx`select public.aceptar_invitacion(${invitaciones.pGar}::uuid)`;
      }),
    );
    expect(errorSinUsuarioAceptar).toMatchObject({
      code: "28000",
      message: "no_autenticado",
    });
  });
});

describe("restricciones de members para invitaciones", () => {
  it("exige correo normalizado, coherencia de pendientes y unicidad por negocio", async () => {
    await esperarCodigoError(
      sqlMig()`
        insert into public.members (
          business_id, user_id, correo, rol, nombre, es_atendible, activo,
          estado_invitacion
        )
        values (
          ${negocios.e}::uuid, null, ${`Mayus-${runId}@Ejemplo.Test`}, 'staff',
          'Correo inválido', true, false, 'pendiente'
        )
      `,
      "23514",
    );

    await esperarCodigoError(
      sqlMig()`
        insert into public.members (
          business_id, user_id, correo, rol, nombre, es_atendible, activo,
          estado_invitacion
        )
        values (
          ${negocios.e}::uuid, null, ${`activo-${runId}@ejemplo.test`}, 'staff',
          'Pendiente activo', true, true, 'pendiente'
        )
      `,
      "23514",
    );

    await esperarCodigoError(
      sqlMig()`
        insert into public.members (
          business_id, user_id, correo, rol, nombre, es_atendible, activo,
          estado_invitacion
        )
        values (
          ${negocios.e}::uuid, ${usuarios.ownerE.id}::uuid,
          ${`vinculado-${runId}@ejemplo.test`}, 'staff', 'Pendiente vinculado',
          true, false, 'pendiente'
        )
      `,
      "23514",
    );

    await sqlMig()`
      insert into public.members (
        business_id, user_id, correo, rol, nombre, es_atendible, activo,
        estado_invitacion
      )
      values (
        ${negocios.e}::uuid, null, ${`unico-${runId}@ejemplo.test`}, 'staff',
        'Invitación única', true, false, 'pendiente'
      )
    `;
    await esperarCodigoError(
      sqlMig()`
        insert into public.members (
          business_id, user_id, correo, rol, nombre, es_atendible, activo,
          estado_invitacion
        )
        values (
          ${negocios.e}::uuid, null, ${`unico-${runId}@ejemplo.test`}, 'staff',
          'Duplicada mismo negocio', true, false, 'pendiente'
        )
      `,
      "23505",
    );

    // El mismo correo sí puede invitarse en otro negocio.
    await sqlMig()`
      insert into public.members (
        business_id, user_id, correo, rol, nombre, es_atendible, activo,
        estado_invitacion
      )
      values (
        ${negocios.conc}::uuid, null, ${`unico-${runId}@ejemplo.test`}, 'staff',
        'Mismo correo otro negocio', true, false, 'pendiente'
      )
    `;

    const [duplicado] = await sqlMig()<{ total: number }[]>`
      select count(*)::int as total
      from public.members
      where correo = ${`unico-${runId}@ejemplo.test`}
    `;
    expect(duplicado.total).toBe(2);

    // El dueño solo puede borrar invitaciones pendientes (política DELETE).
    const borradoAceptado = await conUsuario(usuarios.ownerE.id, (db) =>
      consultar<{ id: string }>(
        db,
        sql`
          delete from public.members
          where id = ${miembros.staffE}::uuid
          returning id
        `,
      ),
    );
    expect(borradoAceptado).toEqual([]);
  });
});
