import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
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
import { procesarPush } from "@/features/notificaciones/push";
import {
  activarPush,
  desactivarPush,
} from "@/features/notificaciones/push-actions";
import { gestionarCita } from "@/features/reservas/gestion";
import { crearReservaPublica } from "@/features/reservas/reserva";
import { conAnonimo, conUsuario } from "@/lib/db/tenant";
import {
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  sumarDiasFechaLocal,
} from "@/lib/fechas";
import type {
  AdaptadorPush,
  MensajePush,
  ResultadoEnvioPush,
  SuscripcionPush,
} from "@/lib/push";
import {
  conectarMigracion,
  crearUsuarioAuth,
  esperarCodigoError,
  filasMigracion,
  hashToken,
  telefonoColombiano,
} from "./soporte";

const sesionActual = vi.hoisted(() => ({ valor: null as unknown }));
vi.mock("@/features/negocio/queries", () => ({
  requerirContextoNegocio: async () => sesionActual.valor,
}));

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const crearFixture = (letra: string) => ({
  usuario: randomUUID(),
  negocio: randomUUID(),
  miembro: randomUUID(),
  servicio: randomUUID(),
  slug: `push-${letra}-${runId}`,
});
const A = crearFixture("a");
const B = crearFixture("b");
const negocios = [A.negocio, B.negocio];
let conexion: Sql | undefined;

function db(): Sql {
  if (!conexion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return conexion;
}

function entrarComo(f: typeof A, rol: "owner" | "staff" = "owner") {
  sesionActual.valor = {
    usuario: { id: f.usuario },
    contexto: { negocioId: f.negocio, rol },
  } as unknown as SesionConNegocio;
}

const navegador = (nombre: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${runId}-${nombre}`,
  keys: {
    p256dh: randomBytes(65).toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  },
});

function instante(hora: string): string {
  const fecha = sumarDiasFechaLocal(fechaLocalBogota(new Date()), 4)!;
  return fechaLocalHoraBogotaAUtc(fecha, hora)!.toISOString();
}

async function reservar(): Promise<string> {
  const resultado = await crearReservaPublica(
    A.slug,
    {
      servicioId: A.servicio,
      miembroId: A.miembro,
      inicio: instante("10:00"),
      cliente: {
        nombre: "Cliente Secreto",
        telefono: telefonoColombiano(),
        correo: "",
        autorizaDatos: true,
        autorizaWhatsapp: false,
      },
      idempotencia: `idem-${randomUUID()}`,
    },
    hashToken(),
  );
  if (!resultado.ok) {
    throw new Error(`La reserva falló: ${resultado.codigo}`);
  }
  return resultado.tokenConfirmacion;
}

function falso(respuesta: ResultadoEnvioPush = { ok: true }) {
  const enviados: { destino: SuscripcionPush; mensaje: MensajePush }[] = [];
  const adaptador: AdaptadorPush = {
    async enviar(destino, mensaje) {
      enviados.push({ destino, mensaje });
      return respuesta;
    },
  };
  return { adaptador, enviados };
}

const envios = () =>
  filasMigracion<{ tipo: string; estado: string; intentos: number }>(
    db()`select tipo, estado, intentos from public.push_deliveries where business_id = any(${negocios}::uuid[]) order by creado_en`,
  );
const dispositivos = () =>
  filasMigracion<{ business_id: string; endpoint: string }>(
    db()`select business_id, endpoint from public.push_subscriptions where business_id = any(${negocios}::uuid[])`,
  );

beforeAll(async () => {
  vi.stubEnv("PUSH_MODO_PRUEBA", "true");
  conexion = conectarMigracion();
  for (const f of [A, B]) {
    await crearUsuarioAuth(db(), f.usuario, `${f.slug}@ejemplo.test`);
    await db()`insert into public.businesses (id, nombre, slug, slot_interval_min, min_advance_min, max_advance_days)
      values (${f.negocio}::uuid, ${f.slug}, ${f.slug}, 15, 30, 60)`;
    await db()`insert into public.subscriptions (business_id, plan, estado) values (${f.negocio}::uuid, 'pro', 'activa')`;
    await db()`insert into public.members (id, business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion)
      values (${f.miembro}::uuid, ${f.negocio}::uuid, ${f.usuario}::uuid, 'owner', 'Ana', true, true, 'aceptada')`;
    await db()`insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
      values (${f.servicio}::uuid, ${f.negocio}::uuid, 'Corte', 30, 5000000, true)`;
    await db()`insert into public.member_services (business_id, member_id, service_id)
      values (${f.negocio}::uuid, ${f.miembro}::uuid, ${f.servicio}::uuid)`;
    await db()`insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
      select ${f.negocio}::uuid, ${f.miembro}::uuid, dia, '08:00'::time, '18:00'::time from generate_series(0, 6) as dia`;
  }
});

beforeEach(async () => {
  for (const tabla of [
    "push_subscriptions",
    "rate_limits",
    "appointments",
    "customers",
  ]) {
    await db()`delete from public.${db()(tabla)} where business_id = any(${negocios}::uuid[])`;
  }
  entrarComo(A);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  if (!conexion) {
    return;
  }
  for (const tabla of [
    "rate_limits",
    "appointments",
    "customers",
    "members",
    "services",
    "subscriptions",
  ]) {
    await db()`delete from public.${db()(tabla)} where business_id = any(${negocios}::uuid[])`;
  }
  // En cascada: dispositivos y envíos.
  await db()`delete from public.businesses where id = any(${negocios}::uuid[])`;
  await db()`delete from auth.users where id = any(${[A.usuario, B.usuario]}::uuid[])`;
  await db().end();
});

describe("push del dueño", () => {
  it("reservar, mover y cancelar generan un solo envío por evento y dispositivo", async () => {
    expect(await activarPush(navegador("uno"))).toEqual({ ok: true });
    expect(await activarPush(navegador("dos"))).toEqual({ ok: true });
    entrarComo(B);
    expect(await activarPush(navegador("ajeno"))).toEqual({ ok: true });

    const token = await reservar();
    const { adaptador, enviados } = falso();
    // Dos ejecuciones a la vez no repiten avisos.
    await Promise.all([
      procesarPush({ adaptador }),
      procesarPush({ adaptador }),
    ]);
    expect(enviados.map((e) => e.destino.endpoint).sort()).toEqual(
      ["dos", "uno"].map((n) => navegador(n).endpoint),
    );
    expect(enviados[0].mensaje.titulo).toBe("Nueva reserva");
    expect(JSON.stringify(enviados)).not.toContain("Secreto");

    expect(
      await gestionarCita(
        A.slug,
        {
          accion: "reprogramar",
          token,
          inicio: instante("11:00"),
          miembroId: null,
        },
        hashToken(),
      ),
    ).toMatchObject({ ok: true });
    expect(
      await gestionarCita(A.slug, { accion: "cancelar", token }, hashToken()),
    ).toMatchObject({ ok: true });
    await procesarPush({ adaptador });
    await procesarPush({ adaptador });
    expect(enviados.map((e) => e.mensaje.titulo).sort()).toEqual([
      "Cita cancelada",
      "Cita cancelada",
      "Cita reprogramada",
      "Cita reprogramada",
      "Nueva reserva",
      "Nueva reserva",
    ]);
    expect((await envios()).every((e) => e.estado === "enviado")).toBe(true);
  });

  it("reintenta los fallos temporales y borra el dispositivo caducado", async () => {
    await activarPush(navegador("uno"));
    await reservar();
    const temporal = falso({
      ok: false,
      codigo: "error_http_503",
      reintentable: true,
      caducada: false,
    });
    const ahora = new Date();
    expect(
      await procesarPush({ ahora, adaptador: temporal.adaptador }),
    ).toMatchObject({ reintentos: 1 });
    expect(await procesarPush({ ahora, ...temporal })).toMatchObject({
      reclamadas: 0,
    });
    const caducada = falso({
      ok: false,
      codigo: "error_http_410",
      reintentable: false,
      caducada: true,
    });
    expect(
      await procesarPush({
        ahora: new Date(ahora.getTime() + 6 * 60_000),
        adaptador: caducada.adaptador,
      }),
    ).toMatchObject({ caducadas: 1 });
    expect(await dispositivos()).toEqual([]);
    expect(await envios()).toEqual([]);
  });

  it("sin dispositivos o con el dueño inactivo no encola nada", async () => {
    await reservar();
    expect(await envios()).toEqual([]);
    await activarPush(navegador("uno"));
    await db()`delete from public.appointments where business_id = ${A.negocio}::uuid`;
    await db()`update public.members set user_id = ${B.usuario}::uuid where id = ${A.miembro}::uuid`;
    try {
      await reservar();
      expect(await envios()).toEqual([]);
    } finally {
      await db()`update public.members set user_id = ${A.usuario}::uuid where id = ${A.miembro}::uuid`;
    }
  });

  it("un navegador pertenece a una sola cuenta y nadie borra el ajeno", async () => {
    const compartido = navegador("compartido");
    await activarPush(compartido);
    entrarComo(B);
    await desactivarPush(compartido.endpoint);
    expect((await dispositivos()).map((d) => d.business_id)).toEqual([
      A.negocio,
    ]);
    await activarPush(compartido);
    expect((await dispositivos()).map((d) => d.business_id)).toEqual([
      B.negocio,
    ]);
    await desactivarPush(compartido.endpoint);
    expect(await dispositivos()).toEqual([]);
  });

  it("conserva como máximo diez dispositivos por cuenta", async () => {
    for (let i = 0; i < 11; i += 1) {
      const { endpoint, keys } = navegador(`n${i}`);
      await conUsuario(A.usuario, (tx) =>
        tx.execute(
          sql`select public.registrar_push(${endpoint}, ${keys.p256dh}, ${keys.auth})`,
        ),
      );
    }
    const guardados = (await dispositivos()).map((d) => d.endpoint);
    expect(guardados).toHaveLength(10);
    expect(guardados).not.toContain(navegador("n0").endpoint);
  });

  it("rechaza al staff y destinos que no son de push", async () => {
    entrarComo(A, "staff");
    expect(await activarPush(navegador("uno"))).toMatchObject({ ok: false });
    entrarComo(A);
    expect(
      await activarPush({
        ...navegador("uno"),
        endpoint: "https://169.254.169.254/latest",
      }),
    ).toMatchObject({ ok: false });
    expect(await dispositivos()).toEqual([]);
  });

  it("las tablas y la cola están cerradas a la app", async () => {
    for (const consulta of [
      sql`select 1 from public.push_subscriptions`,
      sql`select 1 from public.push_deliveries`,
      sql`select * from public.reclamar_push(now(), 1)`,
    ]) {
      await esperarCodigoError(
        conUsuario(A.usuario, (tx) => tx.execute(consulta)),
        "42501",
      );
    }
    await esperarCodigoError(
      conAnonimo((tx) =>
        tx.execute(sql`select public.registrar_push('https://x', 'a', 'b')`),
      ),
      "42501",
    );
  });
});
