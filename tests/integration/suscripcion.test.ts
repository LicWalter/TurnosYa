import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  ESTADOS_SUSCRIPCION,
  PLANES_MVP,
  type EstadoSuscripcion,
  type Plan,
} from "@/config/planes";
import { guardarColorMarca } from "@/features/negocio/ajustes";
import type { SesionConNegocio } from "@/features/negocio/queries";
import { obtenerNegocioPublico } from "@/features/reservas/publico";
import { crearReservaPublica } from "@/features/reservas/reserva";
import {
  calcularPlanEfectivo,
  obtenerDerechos,
} from "@/features/suscripcion/derechos";
import { obtenerUsoPlan } from "@/features/suscripcion/queries";
import { conUsuario } from "@/lib/db/tenant";
import {
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  sumarDiasFechaLocal,
} from "@/lib/fechas";
import {
  conectarMigracion,
  crearUsuarioAuth,
  esperarCodigoError,
  filasMigracion,
  hashToken,
  telefonoColombiano,
} from "./soporte";

const sesionActual = vi.hoisted(() => ({ valor: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/negocio/queries", () => ({
  requerirContextoNegocio: async () => sesionActual.valor,
}));

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const ids = {
  dueno: randomUUID(),
  staff: randomUUID(),
  negocio: randomUUID(),
  miembro: randomUUID(),
  miembroStaff: randomUUID(),
  servicio: randomUUID(),
  cliente: randomUUID(),
};
const slug = `plan-${runId}`;
let conexion: Sql | undefined;

function db(): Sql {
  if (!conexion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return conexion;
}

function sesion(rol: "owner" | "staff"): SesionConNegocio {
  return {
    usuario: { id: rol === "owner" ? ids.dueno : ids.staff },
    contexto: { negocioId: ids.negocio, rol },
  } as unknown as SesionConNegocio;
}

async function fijarPlan(
  plan: Plan,
  estado: EstadoSuscripcion = "activa",
  fin: Date | null = null,
): Promise<void> {
  await db()`update public.subscriptions
    set plan = ${plan}, estado = ${estado}, periodo_actual_fin = ${fin?.toISOString() ?? null}::timestamptz
    where business_id = ${ids.negocio}::uuid`;
}

function hace(dias: number): Date {
  return new Date(Date.now() - dias * 86_400_000);
}

async function reservar(autorizaWhatsapp = false) {
  const fecha = sumarDiasFechaLocal(fechaLocalBogota(new Date()), 40);
  const inicio = fecha ? fechaLocalHoraBogotaAUtc(fecha, "10:00") : null;
  if (!inicio) {
    throw new Error("Fecha de prueba inválida.");
  }
  return crearReservaPublica(
    slug,
    {
      servicioId: ids.servicio,
      miembroId: ids.miembro,
      inicio: inicio.toISOString(),
      cliente: {
        nombre: "Cliente Plan",
        telefono: telefonoColombiano(),
        correo: "cliente@ejemplo.test",
        autorizaDatos: true,
        autorizaWhatsapp,
      },
      idempotencia: `idem-${randomUUID()}`,
    },
    hashToken(),
  );
}

/** Citas del mes ya creadas, en días distintos y lejos de la que se reserva. */
async function sembrarCitas(cantidad: number): Promise<void> {
  await db()`insert into public.appointments (business_id, customer_id, member_id, service_id,
      servicio_nombre, duracion_min, precio_centavos, inicio, fin, estado)
    select ${ids.negocio}::uuid, ${ids.cliente}::uuid, ${ids.miembro}::uuid, ${ids.servicio}::uuid,
      'Corte', 30, 5000000, base, base + interval '30 minutes', 'confirmada'
    from (select date_trunc('hour', now()) + make_interval(days => dia) as base
      from generate_series(1, ${cantidad}::int) as dia) as dias`;
}

async function limpiar(): Promise<void> {
  for (const tabla of [
    "rate_limits",
    "notifications",
    "appointment_tokens",
    "reminders",
    "appointments",
  ]) {
    await db()`delete from public.${db()(tabla)} where business_id = ${ids.negocio}::uuid`;
  }
}

beforeAll(async () => {
  conexion = conectarMigracion();
  await crearUsuarioAuth(db(), ids.dueno, `${slug}@ejemplo.test`);
  await crearUsuarioAuth(db(), ids.staff, `staff-${slug}@ejemplo.test`);
  await db()`insert into public.businesses (id, nombre, slug, slot_interval_min, min_advance_min, max_advance_days)
    values (${ids.negocio}::uuid, 'Estudio Plan', ${slug}, 15, 30, 60)`;
  await db()`insert into public.subscriptions (business_id, plan, estado) values (${ids.negocio}::uuid, 'gratis', 'activa')`;
  await db()`insert into public.members (id, business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion)
    values (${ids.miembro}::uuid, ${ids.negocio}::uuid, ${ids.dueno}::uuid, 'owner', 'Ana', true, true, 'aceptada'),
           (${ids.miembroStaff}::uuid, ${ids.negocio}::uuid, ${ids.staff}::uuid, 'staff', 'Beto', true, false, 'aceptada')`;
  await db()`insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
    values (${ids.servicio}::uuid, ${ids.negocio}::uuid, 'Corte', 30, 5000000, true)`;
  await db()`insert into public.member_services (business_id, member_id, service_id)
    values (${ids.negocio}::uuid, ${ids.miembro}::uuid, ${ids.servicio}::uuid)`;
  await db()`insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
    select ${ids.negocio}::uuid, ${ids.miembro}::uuid, dia, '08:00'::time, '18:00'::time from generate_series(0, 6) as dia`;
  await db()`insert into public.customers (id, business_id, nombre, telefono)
    values (${ids.cliente}::uuid, ${ids.negocio}::uuid, 'Cliente Base', ${telefonoColombiano()})`;
});

beforeEach(async () => {
  sesionActual.valor = sesion("owner");
  await limpiar();
});

afterAll(async () => {
  if (!conexion) {
    return;
  }
  try {
    await limpiar();
    for (const tabla of [
      "customers",
      "working_hours",
      "member_services",
      "services",
      "subscriptions",
      "members",
    ]) {
      await db()`delete from public.${db()(tabla)} where business_id = ${ids.negocio}::uuid`;
    }
    await db()`delete from public.businesses where id = ${ids.negocio}::uuid`;
    await db()`delete from auth.users where id = any(${[ids.dueno, ids.staff]}::uuid[])`;
  } finally {
    await conexion.end();
    conexion = undefined;
  }
});

describe("plan efectivo", () => {
  it("SQL y TypeScript coinciden en todos los planes, estados y bordes", async () => {
    const fin = new Date("2026-12-10T05:00:00.000Z");
    const gracia = 5 * 86_400_000;
    const casos = PLANES_MVP.flatMap((plan) =>
      ESTADOS_SUSCRIPCION.flatMap((estado) =>
        [null, fin].flatMap((periodo) =>
          [-1, 0, 1, gracia - 1, gracia].map((ms) => ({
            plan,
            estado,
            fin: periodo?.toISOString() ?? null,
            ahora: new Date(fin.getTime() + ms).toISOString(),
          })),
        ),
      ),
    );
    const filas = await filasMigracion<{ efectivo: string }>(
      db()`select private.plan_efectivo(c.plan, c.estado, c.fin, c.ahora) as efectivo
        from jsonb_array_elements(${db().json(casos)}) with ordinality as e(v, n)
        cross join lateral jsonb_to_record(e.v) as c(plan text, estado text, fin timestamptz, ahora timestamptz)
        order by e.n`,
    );
    expect(filas).toHaveLength(casos.length);
    expect(filas.map((fila) => fila.efectivo)).toEqual(
      casos.map((caso) =>
        calcularPlanEfectivo(
          {
            plan: caso.plan,
            estado: caso.estado,
            periodoActualFin: caso.fin ? new Date(caso.fin) : null,
          },
          new Date(caso.ahora),
        ),
      ),
    );
  });

  it("los roles de la app no ejecutan la función interna", async () => {
    await esperarCodigoError(
      conUsuario(ids.dueno, (base) =>
        base.execute(
          "select private.plan_efectivo('pro', 'activa', null, now())",
        ),
      ),
      "42501",
    );
  });

  it("cambiar el plan en la base cambia los derechos sin reiniciar", async () => {
    const leer = () =>
      conUsuario(ids.dueno, (base) => obtenerDerechos(base, ids.negocio));
    await fijarPlan("pro");
    expect((await leer()).plan).toBe("pro");
    await fijarPlan("pro", "vencida");
    expect((await leer()).plan).toBe("gratis");
    await fijarPlan("basico", "activa", hace(4));
    expect((await leer()).plan).toBe("basico");
    await fijarPlan("basico", "activa", hace(6));
    expect((await leer()).plan).toBe("gratis");
  });
});

describe("límites en la reserva pública", () => {
  it("un plan Pro vencido vuelve al tope de 30 citas y solo a correo", async () => {
    await fijarPlan("pro", "activa", hace(6));
    await sembrarCitas(29);
    expect(await reservar(true)).toMatchObject({ ok: true });
    const canales = await filasMigracion<{ canal: string }>(
      db()`select distinct canal from public.reminders where business_id = ${ids.negocio}::uuid`,
    );
    expect(canales).toEqual([{ canal: "correo" }]);
    expect(await obtenerUsoPlan(sesion("owner"))).toMatchObject({
      derechos: { plan: "gratis" },
      suscripcion: { plan: "pro" },
      profesionales: 1,
      citasMes: 30,
    });
  });

  it("rechaza la cita 31 en Gratis y la admite al pasar a Básico", async () => {
    await fijarPlan("gratis");
    await sembrarCitas(30);
    expect(await reservar()).toMatchObject({ ok: false, codigo: "cupo_plan" });
    await fijarPlan("basico");
    expect(await reservar(true)).toMatchObject({ ok: true });
    const canales = await filasMigracion<{ canal: string }>(
      db()`select distinct canal from public.reminders where business_id = ${ids.negocio}::uuid`,
    );
    expect(canales).toEqual([{ canal: "whatsapp" }]);
  });
});

describe("color de marca", () => {
  it("solo el dueño en Pro lo guarda, y deja de publicarse al vencer", async () => {
    await fijarPlan("basico");
    expect(await guardarColorMarca({ color: "#123456" })).toMatchObject({
      ok: false,
    });
    await fijarPlan("pro");
    sesionActual.valor = sesion("staff");
    expect(await guardarColorMarca({ color: "#123456" })).toMatchObject({
      ok: false,
    });
    sesionActual.valor = sesion("owner");
    expect(await guardarColorMarca({ color: "#123456" })).toEqual({ ok: true });
    expect((await obtenerNegocioPublico(slug))?.negocio.colorMarca).toBe(
      "#123456",
    );
    await fijarPlan("pro", "vencida");
    expect((await obtenerNegocioPublico(slug))?.negocio.colorMarca).toBeNull();
  });

  it("la base rechaza un color con formato inválido", async () => {
    await esperarCodigoError(
      db()`update public.businesses set color_marca = 'red' where id = ${ids.negocio}::uuid`.then(
        () => undefined,
      ),
      "23514",
    );
  });
});
