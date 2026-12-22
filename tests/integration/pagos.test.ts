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
import type { SesionConNegocio } from "@/features/negocio/queries";
import { obtenerEstadoPagos } from "@/features/suscripcion/pagos/queries";
import {
  cancelarRenovacion,
  iniciarPrueba,
  procesarCobros,
  registrarEventoPago,
  suscribir,
  type PlanPago,
} from "@/features/suscripcion/pagos/servicio";
import { conAnonimo, conPagos, conUsuario } from "@/lib/db/tenant";
import type { AdaptadorPagos, EstadoTransaccion } from "@/lib/pagos";
import { sql } from "drizzle-orm";
import {
  conectarMigracion,
  crearUsuarioAuth,
  esperarCodigoError,
  filasMigracion,
} from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const A = { negocio: randomUUID(), dueno: randomUUID() };
const B = { negocio: randomUUID(), dueno: randomUUID() };
const DIA = 86_400_000;
// Fechas pasadas: `reclamar_cobros` recorre toda la base y así no alcanza
// suscripciones ajenas a la prueba.
const T0 = new Date("2020-01-10T15:00:00Z");
const mas = (dias: number) => new Date(T0.getTime() + dias * DIA);

let conexion: Sql | undefined;
function db(): Sql {
  if (!conexion) throw new Error("Sin conexión de migración.");
  return conexion;
}

/** Wompi en memoria: aplica la misma unicidad de referencia que el real. */
function crearWompi() {
  const transacciones = new Map<
    string,
    {
      id: string;
      referencia: string;
      estado: EstadoTransaccion;
      montoCentavos: number;
    }
  >();
  const control = {
    respuesta: "aprobado" as EstadoTransaccion,
    perderRespuesta: false,
  };
  const adaptador: AdaptadorPagos = {
    obtenerAceptacion: async () => null,
    crearFuente: async ({ token }) =>
      token === "mala"
        ? { ok: false, codigo: "error_http_422", seguro: true }
        : { ok: true, id: "3891" },
    cobrar: vi.fn(async ({ referencia, montoCentavos }) => {
      if (transacciones.has(referencia)) {
        return { ok: false, codigo: "error_http_422", seguro: false } as const;
      }
      const transaccion = {
        id: `tx-${referencia}`,
        referencia,
        estado: control.respuesta,
        montoCentavos,
      };
      transacciones.set(referencia, transaccion);
      return control.perderRespuesta
        ? ({ ok: false, codigo: "error_red", seguro: false } as const)
        : ({ ok: true, transaccion } as const);
    }),
    consultar: async (id) =>
      [...transacciones.values()].find((t) => t.id === id) ?? null,
  };
  return { adaptador, control, transacciones };
}
let wompi = crearWompi();

const alta = (plan: PlanPago, ahora: Date, token = "buena") =>
  suscribir(
    {
      negocioId: A.negocio,
      correo: "a@ejemplo.test",
      plan,
      token,
      aceptaTerminos: "t",
      aceptaDatos: "d",
    },
    wompi.adaptador,
    ahora,
  );
const cron = (ahora: Date) => procesarCobros(ahora, wompi.adaptador);

async function suscripcion() {
  const [fila] = await filasMigracion<{
    plan: string;
    estado: string;
    fin: Date | null;
    efectivo: string;
  }>(
    db()`select plan, estado, periodo_actual_fin as fin, id_pasarela from public.subscriptions where business_id = ${A.negocio}::uuid`,
  );
  return fila;
}
async function efectivo(ahora: Date): Promise<string> {
  const [fila] = await filasMigracion<{ p: string }>(
    db()`select private.plan_efectivo(plan, estado, periodo_actual_fin, ${ahora.toISOString()}::timestamptz) as p
      from public.subscriptions where business_id = ${A.negocio}::uuid`,
  );
  return fila.p;
}
const pagos = () =>
  filasMigracion<{ estado: string; referencia: string; monto: number }>(
    db()`select estado, referencia, monto_centavos::int as monto from public.subscription_payments
      where business_id = ${A.negocio}::uuid order by creado_en`,
  );

beforeAll(async () => {
  conexion = conectarMigracion();
  for (const [n, x] of [A, B].entries()) {
    await crearUsuarioAuth(db(), x.dueno, `pagos-${n}-${runId}@ejemplo.test`);
    await db()`insert into public.businesses (id, nombre, slug) values (${x.negocio}::uuid, 'Pagos', ${`pagos-${n}-${runId}`})`;
    await db()`insert into public.members (business_id, user_id, rol, nombre) values (${x.negocio}::uuid, ${x.dueno}::uuid, 'owner', 'Dueño')`;
    await db()`insert into public.subscriptions (business_id, plan, estado) values (${x.negocio}::uuid, 'gratis', 'activa')`;
  }
});

beforeEach(async () => {
  wompi = crearWompi();
  await db()`delete from public.subscription_payments where business_id = ${A.negocio}::uuid`;
  await db()`update public.subscriptions set plan = 'gratis', estado = 'activa', periodo_actual_fin = null,
    id_pasarela = null, correo_pago = null, plan_siguiente = null, prueba_usada_en = null
    where business_id = ${A.negocio}::uuid`;
  await db()`update public.businesses set eliminar_despues_de = null where id = ${A.negocio}::uuid`;
});

afterAll(async () => {
  await db()`delete from public.webhook_events where proveedor = 'wompi' and payload->>'referencia' like 'turnoya-%'
    and event_id like 'tx-turnoya-%'`;
  for (const x of [A, B]) {
    await db()`delete from public.subscriptions where business_id = ${x.negocio}::uuid`;
    await db()`delete from public.members where business_id = ${x.negocio}::uuid`;
    await db()`delete from public.businesses where id = ${x.negocio}::uuid`;
    await db()`delete from auth.users where id = ${x.dueno}::uuid`;
  }
  await db().end();
});

describe("prueba gratuita", () => {
  it("dura 14 días, se usa una vez y sin tarjeta termina en Gratis", async () => {
    expect(await iniciarPrueba(A.negocio, "pro", T0)).toBe("ok");
    expect(await iniciarPrueba(A.negocio, "pro", T0)).toBe("prueba_usada");
    expect(await efectivo(mas(13.9))).toBe("pro");
    expect(await efectivo(mas(14))).toBe("gratis");
    await cron(mas(14));
    expect(await suscripcion()).toMatchObject({ estado: "vencida" });
    expect(await pagos()).toHaveLength(0);
  });

  it("con tarjeta cobra al terminar, no antes", async () => {
    await iniciarPrueba(A.negocio, "basico", T0);
    expect(await alta("pro", mas(2))).toBe("programado");
    await cron(mas(13));
    expect(await pagos()).toHaveLength(0);
    await cron(mas(14));
    expect(await pagos()).toMatchObject([
      { estado: "aprobado", monto: 4_500_000 },
    ]);
    expect(await suscripcion()).toMatchObject({
      plan: "pro",
      estado: "activa",
      fin: new Date("2020-02-24T15:00:00Z"),
    });
  });
});

describe("cobro y renovación", () => {
  it("activa por un mes, renueva desde el vencimiento y no cobra dos veces", async () => {
    expect(await alta("basico", T0)).toBe("aprobado");
    expect(await suscripcion()).toMatchObject({
      plan: "basico",
      fin: new Date("2020-02-10T15:00:00Z"),
    });
    await cron(mas(20));
    expect(await pagos()).toHaveLength(1);
    // Dos ejecuciones del cron a la vez abren un solo cobro.
    await Promise.all([cron(mas(31.1)), cron(mas(31.1))]);
    expect(await pagos()).toHaveLength(2);
    expect(wompi.transacciones.size).toBe(2);
    expect(await suscripcion()).toMatchObject({
      fin: new Date("2020-03-10T15:00:00Z"),
    });
  });

  it("un alta rechazada deja el negocio en Gratis", async () => {
    expect(await alta("basico", T0, "mala")).toBe("tarjeta_rechazada");
    wompi.control.respuesta = "rechazado";
    expect(await alta("basico", T0)).toBe("rechazado");
    expect(await efectivo(T0)).toBe("gratis");
    await cron(mas(2));
    expect(await pagos()).toHaveLength(1);
  });

  it("renovación fallida: gracia de 5 días con un intento diario y luego Gratis", async () => {
    await alta("pro", T0);
    wompi.control.respuesta = "rechazado";
    await cron(mas(31));
    expect(await suscripcion()).toMatchObject({ estado: "gracia" });
    await cron(mas(31.5));
    expect(await pagos()).toHaveLength(2);
    await cron(mas(32.1));
    expect(await pagos()).toHaveLength(3);
    expect(await efectivo(mas(35.9))).toBe("pro");
    expect(await efectivo(mas(36))).toBe("gratis");
    await cron(mas(36));
    expect(await suscripcion()).toMatchObject({ estado: "vencida" });
    const total = (await pagos()).length;
    await cron(mas(40));
    expect(await pagos()).toHaveLength(total);
  });

  it("pagar dentro de la gracia continúa el periodo anterior", async () => {
    await alta("basico", T0);
    wompi.control.respuesta = "rechazado";
    await cron(mas(31));
    wompi.control.respuesta = "aprobado";
    expect(await alta("basico", mas(33))).toBe("aprobado");
    expect(await suscripcion()).toMatchObject({
      estado: "activa",
      fin: new Date("2020-03-10T15:00:00Z"),
    });
  });

  it("si se pierde la respuesta reintenta la misma referencia y no duplica", async () => {
    wompi.control.perderRespuesta = true;
    expect(await alta("basico", T0)).toBe("pendiente");
    // Otro intento del dueño no abre un segundo cobro.
    expect(await alta("basico", mas(0.001))).toBe("pendiente");
    wompi.control.perderRespuesta = false;
    await cron(mas(0.1));
    expect(wompi.transacciones.size).toBe(1);
    const [cobro] = await pagos();
    expect(cobro.estado).toBe("pendiente");
    const [transaccion] = wompi.transacciones.values();
    expect(
      await registrarEventoPago("transaction.updated", transaccion, mas(0.2)),
    ).toBe("ok");
    expect(await suscripcion()).toMatchObject({ plan: "basico" });
  });

  it("cambiar de plan en un periodo pagado aplica en la renovación", async () => {
    await alta("basico", T0);
    expect(await alta("pro", mas(5))).toBe("programado");
    expect(await efectivo(mas(6))).toBe("basico");
    await cron(mas(31));
    expect(await pagos()).toMatchObject([
      { monto: 2_500_000 },
      { monto: 4_500_000 },
    ]);
    expect(await efectivo(mas(32))).toBe("pro");
  });

  it("cancelar conserva lo pagado y no vuelve a cobrar", async () => {
    await alta("basico", T0);
    expect(await cancelarRenovacion(A.negocio)).toBe("ok");
    expect(await efectivo(mas(30))).toBe("basico");
    await cron(mas(31));
    expect(await efectivo(mas(31))).toBe("gratis");
    expect(await pagos()).toHaveLength(1);
  });

  it("no cobra a un negocio que se está eliminando", async () => {
    await alta("basico", T0);
    await db()`update public.businesses set eliminar_despues_de = now() where id = ${A.negocio}::uuid`;
    await cron(mas(31));
    expect(await pagos()).toHaveLength(1);
  });
});

describe("eventos", () => {
  it("un evento repetido o con otro monto no cambia la suscripción", async () => {
    wompi.control.respuesta = "pendiente";
    expect(await alta("basico", T0)).toBe("pendiente");
    const [t] = wompi.transacciones.values();
    const evento = (cambios: Partial<typeof t>) =>
      registrarEventoPago("transaction.updated", { ...t, ...cambios }, T0);
    expect(await evento({ id: `${t.id}-x`, estado: "aprobado" })).toBe(
      "transaccion_distinta",
    );
    expect(await evento({ estado: "error", referencia: "ajena" })).toBe(
      "no_encontrado",
    );
    expect(await evento({ estado: "aprobado", montoCentavos: 100 })).toBe(
      "monto_distinto",
    );
    expect(await efectivo(T0)).toBe("gratis");
    // La consulta del cron resuelve lo que el evento no pudo.
    t.estado = "aprobado";
    await cron(mas(0.1));
    const antes = await suscripcion();
    expect(antes).toMatchObject({ plan: "basico", estado: "activa" });
    expect(await evento({ estado: "aprobado" })).toBe("repetido");
    expect(await evento({ estado: "rechazado" })).toBe("repetido");
    expect(await suscripcion()).toEqual(antes);
  });
});

describe("aislamiento", () => {
  it("cada dueño ve solo sus pagos y nadie escribe ni ejecuta las RPC", async () => {
    await alta("basico", T0);
    const sesion = (x: typeof A) =>
      ({
        usuario: { id: x.dueno },
        contexto: { negocioId: A.negocio, rol: "owner" },
      }) as unknown as SesionConNegocio;
    expect((await obtenerEstadoPagos(sesion(A))).pagos).toHaveLength(1);
    expect(await obtenerEstadoPagos(sesion(B))).toMatchObject({
      tieneTarjeta: false,
      pagos: [],
    });

    const intentos = [
      sql`select public.guardar_fuente_pago(${A.negocio}::uuid, 'pro', '1', 'x@x.co', now())`,
      sql`select public.iniciar_prueba_plan(${A.negocio}::uuid, 'pro', now())`,
      sql`select public.resolver_cobro('x', 'y', 'aprobado', 1, now())`,
      sql`select public.reclamar_cobros(1, 1, now(), 1)`,
      sql`update public.subscription_payments set estado = 'aprobado'`,
      sql`insert into public.subscription_payments (business_id) values (${A.negocio}::uuid)`,
    ];
    for (const intento of intentos) {
      await esperarCodigoError(
        conUsuario(A.dueno, (tx) => tx.execute(intento)),
        "42501",
      );
      await esperarCodigoError(
        conAnonimo((tx) => tx.execute(intento)),
        "42501",
      );
    }
    // El rol interno tampoco lee tablas.
    await esperarCodigoError(
      conPagos((tx) =>
        tx.execute(sql`select 1 from public.subscription_payments`),
      ),
      "42501",
    );
  });
});
