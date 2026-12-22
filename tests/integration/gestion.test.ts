import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import type { Sql } from "postgres";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { POST as gestionar } from "@/app/api/publico/[slug]/gestion/route";
import { procesarNotificacionesDueno } from "@/features/notificaciones/procesar";
import { procesarRecordatoriosPendientes } from "@/features/recordatorios/procesar";
import { gestionarCita, obtenerCitaGestion } from "@/features/reservas/gestion";
import { crearReservaPublica } from "@/features/reservas/reserva";
import { conAnonimo, conUsuario } from "@/lib/db/tenant";
import type { AdaptadorCorreo, CorreoSalida } from "@/lib/email";
import {
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  sumarDiasFechaLocal,
} from "@/lib/fechas";
import {
  conectarMigracion,
  consultar,
  crearUsuarioAuth,
  esperarCodigoError,
  filasMigracion,
  hashToken,
  telefonoColombiano,
} from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

function crearFixture(sufijo: string) {
  return {
    usuario: randomUUID(),
    negocio: randomUUID(),
    miembro: randomUUID(),
    otroMiembro: randomUUID(),
    sinServicio: randomUUID(),
    servicio: randomUUID(),
    slug: `gestion-${sufijo}-${runId}`,
  };
}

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

function instante(hora: string, dias = 4): string {
  const fecha = sumarDiasFechaLocal(fechaLocalBogota(new Date()), dias);
  const valor = fecha ? fechaLocalHoraBogotaAUtc(fecha, hora) : null;
  if (!valor) {
    throw new Error("Fecha de prueba inválida.");
  }
  return valor.toISOString();
}

async function reservar(
  hora = "10:00",
  fixture = A,
): Promise<{ id: string; token: string }> {
  const resultado = await crearReservaPublica(
    fixture.slug,
    {
      servicioId: fixture.servicio,
      miembroId: fixture.miembro,
      inicio: instante(hora),
      cliente: {
        nombre: "Cliente Gestión",
        telefono: telefonoColombiano(),
        correo: "cliente@ejemplo.test",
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
  const hash = createHash("sha256")
    .update(resultado.tokenConfirmacion)
    .digest("hex");
  const [fila] = await filasMigracion<{ id: string }>(
    db()`select appointment_id as id from public.appointment_tokens where token_hash = ${hash}`,
  );
  return { id: fila.id, token: resultado.tokenConfirmacion };
}

function cancelar(token: string, slug = A.slug) {
  return gestionarCita(slug, { accion: "cancelar", token }, hashToken());
}

function mover(
  token: string,
  inicio: string,
  miembroId: string | null = null,
  slug = A.slug,
) {
  return gestionarCita(
    slug,
    { accion: "reprogramar", token, inicio, miembroId },
    hashToken(),
  );
}

async function leer(id: string) {
  const [fila] = await filasMigracion<{
    estado: string;
    inicio: Date;
    fin: Date;
    member_id: string;
    precio_centavos: number;
  }>(
    db()`select estado, inicio, fin, member_id, precio_centavos from public.appointments where id = ${id}::uuid`,
  );
  return { ...fila, inicio: new Date(fila.inicio).toISOString() };
}

async function avisos(id: string) {
  return filasMigracion<{ tipo: string; correo_estado: string }>(
    db()`select tipo, correo_estado from public.notifications where appointment_id = ${id}::uuid`,
  );
}

async function recordatorios(id: string) {
  const filas = await filasMigracion<{
    tipo: string;
    estado: string;
    programado_para: Date;
  }>(
    db()`select tipo, estado, programado_para from public.reminders where appointment_id = ${id}::uuid order by programado_para`,
  );
  return filas;
}

function correoFalso(): {
  adaptador: AdaptadorCorreo;
  enviados: CorreoSalida[];
} {
  const enviados: CorreoSalida[] = [];
  return {
    enviados,
    adaptador: {
      async enviar(mensaje) {
        enviados.push(mensaje);
        return { ok: true, modoPrueba: true, id: null };
      },
    },
  };
}

async function limpiar(): Promise<void> {
  for (const tabla of [
    "rate_limits",
    "notifications",
    "appointment_tokens",
    "reminders",
    "appointments",
    "customers",
    "time_off",
  ]) {
    await db()`delete from public.${db()(tabla)} where business_id = any(${negocios}::uuid[])`;
  }
}

beforeAll(async () => {
  conexion = conectarMigracion();
  for (const f of [A, B]) {
    await crearUsuarioAuth(db(), f.usuario, `${f.slug}@ejemplo.test`);
    await db()`insert into public.businesses (id, nombre, slug, slot_interval_min, min_advance_min, max_advance_days)
      values (${f.negocio}::uuid, ${`Estudio ${f.slug}`}, ${f.slug}, 15, 30, 60)`;
    await db()`insert into public.subscriptions (business_id, plan, estado) values (${f.negocio}::uuid, 'pro', 'activa')`;
    await db()`insert into public.members (id, business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion)
      values (${f.miembro}::uuid, ${f.negocio}::uuid, ${f.usuario}::uuid, 'owner', 'Ana', true, true, 'aceptada'),
             (${f.otroMiembro}::uuid, ${f.negocio}::uuid, null, 'staff', 'Beto', true, true, 'aceptada'),
             (${f.sinServicio}::uuid, ${f.negocio}::uuid, null, 'staff', 'Caro', true, true, 'aceptada')`;
    await db()`insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
      values (${f.servicio}::uuid, ${f.negocio}::uuid, 'Corte', 30, 5000000, true)`;
    await db()`insert into public.member_services (business_id, member_id, service_id)
      values (${f.negocio}::uuid, ${f.miembro}::uuid, ${f.servicio}::uuid),
             (${f.negocio}::uuid, ${f.otroMiembro}::uuid, ${f.servicio}::uuid)`;
    for (const miembro of [f.miembro, f.otroMiembro, f.sinServicio]) {
      await db()`insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
        select ${f.negocio}::uuid, ${miembro}::uuid, dia, '08:00'::time, '18:00'::time from generate_series(0, 6) as dia`;
    }
  }
});

beforeEach(async () => {
  vi.stubEnv("APP_URL", "https://turnoya.test");
  await limpiar();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  if (!conexion) {
    return;
  }
  try {
    await limpiar();
    for (const tabla of [
      "working_hours",
      "member_services",
      "services",
      "subscriptions",
      "members",
    ]) {
      await db()`delete from public.${db()(tabla)} where business_id = any(${negocios}::uuid[])`;
    }
    await db()`delete from public.businesses where id = any(${negocios}::uuid[])`;
    await db()`delete from auth.users where id = any(${[A.usuario, B.usuario]}::uuid[])`;
  } finally {
    await conexion.end();
    conexion = undefined;
  }
});

describe("cancelar desde el enlace", () => {
  it("libera el horario, anula recordatorios y avisa una sola vez al dueño", async () => {
    const cita = await reservar();
    expect(await cancelar(cita.token)).toEqual({ ok: true });
    expect((await leer(cita.id)).estado).toBe("cancelada");
    expect(
      (await recordatorios(cita.id)).every((r) => r.estado === "cancelado"),
    ).toBe(true);
    await reservar();

    expect(await cancelar(cita.token)).toMatchObject({
      codigo: "cita_cerrada",
    });
    expect(await avisos(cita.id)).toEqual([
      { tipo: "cancelada", correo_estado: "programado" },
    ]);

    const { adaptador, enviados } = correoFalso();
    expect(await procesarNotificacionesDueno({ adaptador })).toMatchObject({
      reclamadas: 1,
      enviadas: 1,
    });
    expect(enviados).toHaveLength(1);
    expect(enviados[0].para).toBe(`${A.slug}@ejemplo.test`);
    expect(enviados[0].texto).toContain("Cliente Gestión canceló su cita.");
    expect(await procesarNotificacionesDueno({ adaptador })).toMatchObject({
      reclamadas: 0,
    });
  });

  it("una cancelación desde el panel no genera aviso", async () => {
    const cita = await reservar();
    await conUsuario(A.usuario, (base) =>
      base.execute(
        sql`update public.appointments set estado = 'cancelada' where id = ${cita.id}::uuid`,
      ),
    );
    expect(await avisos(cita.id)).toEqual([]);
  });

  it("no cancela una cita atendida ni una que ya empezó", async () => {
    const atendida = await reservar();
    await db()`update public.appointments set estado = 'atendida' where id = ${atendida.id}::uuid`;
    expect(await cancelar(atendida.token)).toMatchObject({
      codigo: "cita_cerrada",
    });
    const iniciada = await reservar("11:00");
    await db()`update public.appointments set inicio = now() - interval '5 minutes', fin = now() + interval '25 minutes' where id = ${iniciada.id}::uuid`;
    expect(await cancelar(iniciada.token)).toMatchObject({
      codigo: "cita_iniciada",
    });
    expect((await leer(iniciada.id)).estado).toBe("confirmada");
  });
});

describe("reprogramar desde el enlace", () => {
  it("ocupa el nuevo horario, libera el anterior y recalcula recordatorios", async () => {
    const cita = await reservar();
    const { adaptador } = correoFalso();
    await procesarRecordatoriosPendientes({
      ahora: new Date(Date.now() + 1_000),
      adaptador,
    });
    const nuevo = instante("15:00", 6);
    expect(await mover(cita.token, nuevo)).toEqual({ ok: true });
    expect(await leer(cita.id)).toMatchObject({
      estado: "confirmada",
      inicio: nuevo,
      member_id: A.miembro,
      precio_centavos: 5000000,
    });
    const filas = await recordatorios(cita.id);
    expect(filas.map((f) => [f.tipo, f.estado])).toEqual([
      ["confirmacion", "programado"],
      ["24h", "programado"],
      ["2h", "programado"],
    ]);
    expect(new Date(filas[1].programado_para).getTime()).toBe(
      Date.parse(nuevo) - 24 * 3_600_000,
    );
    expect(await avisos(cita.id)).toEqual([
      { tipo: "reprogramada", correo_estado: "programado" },
    ]);
    // El horario anterior queda libre y el nuevo, ocupado.
    const otra = await reservar();
    expect(await mover(otra.token, nuevo)).toMatchObject({
      codigo: "conflicto_horario",
    });
  });

  it("permite solaparse consigo misma y cambiar de profesional", async () => {
    const cita = await reservar();
    expect(await mover(cita.token, instante("10:15"))).toEqual({ ok: true });
    expect(await mover(cita.token, instante("10:15"), A.otroMiembro)).toEqual({
      ok: true,
    });
    expect((await leer(cita.id)).member_id).toBe(A.otroMiembro);
  });

  it("rechaza destinos inválidos y deja la cita intacta", async () => {
    const cita = await reservar();
    const antes = await leer(cita.id);
    await db()`insert into public.time_off (business_id, member_id, inicio, fin)
      values (${A.negocio}::uuid, ${A.miembro}::uuid, ${instante("16:00")}::timestamptz, ${instante("17:00")}::timestamptz)`;
    const casos: Array<[string, string | null, string]> = [
      [instante("10:00"), null, "mismo_horario"],
      [instante("10:00", -1), null, "horario_no_disponible"],
      [instante("20:00"), null, "horario_no_disponible"],
      [instante("10:07"), null, "horario_no_disponible"],
      [instante("16:15"), null, "horario_no_disponible"],
      [instante("10:00", 70), null, "horario_no_disponible"],
      [instante("12:00"), A.sinServicio, "profesional_no_disponible"],
      [instante("12:00"), B.miembro, "profesional_no_disponible"],
    ];
    for (const [inicio, miembro, codigo] of casos) {
      expect(await mover(cita.token, inicio, miembro)).toMatchObject({
        ok: false,
        codigo,
      });
    }
    expect(await leer(cita.id)).toEqual(antes);
    expect(await avisos(cita.id)).toEqual([]);
  });

  it("dos citas compiten por el mismo hueco y solo una lo obtiene", async () => {
    const una = await reservar("09:00");
    const otra = await reservar("11:00");
    const destino = instante("14:00");
    const resultados = await Promise.all([
      mover(una.token, destino),
      mover(otra.token, destino),
    ]);
    expect(resultados.filter((r) => r.ok)).toHaveLength(1);
    expect(resultados.find((r) => !r.ok)).toMatchObject({
      codigo: "conflicto_horario",
    });
    const perdedora = resultados[0].ok ? otra : una;
    expect(await avisos(perdedora.id)).toEqual([]);
    expect((await leer(perdedora.id)).inicio).not.toBe(destino);
  });
});

describe("validez del enlace", () => {
  it("rechaza tokens de otro negocio, desconocidos, revocados y vencidos", async () => {
    const cita = await reservar();
    expect(await obtenerCitaGestion(A.slug, cita.token)).toMatchObject({
      gestionable: true,
    });
    const invalido = { codigo: "enlace_invalido", estadoHttp: 404 };
    expect(await obtenerCitaGestion(B.slug, cita.token)).toBeNull();
    expect(await cancelar(cita.token, B.slug)).toMatchObject(invalido);
    expect(await cancelar(hashToken())).toMatchObject(invalido);
    expect(await cancelar("abc")).toMatchObject(invalido);
    await db()`update public.appointment_tokens set revocado_en = now() where appointment_id = ${cita.id}::uuid`;
    expect(await cancelar(cita.token)).toMatchObject(invalido);
    await db()`update public.appointment_tokens
      set revocado_en = null, creado_en = now() - interval '2 days', expira_en = now() - interval '1 day'
      where appointment_id = ${cita.id}::uuid`;
    expect(await mover(cita.token, instante("12:00"))).toMatchObject(invalido);
    expect(await obtenerCitaGestion(A.slug, cita.token)).toBeNull();
    expect((await leer(cita.id)).estado).toBe("confirmada");
  });

  it("el enlace del correo funciona y la API limita los intentos", async () => {
    const cita = await reservar();
    const { adaptador, enviados } = correoFalso();
    await procesarRecordatoriosPendientes({
      ahora: new Date(Date.now() + 1_000),
      adaptador,
    });
    const enlace = /https:\/\/turnoya\.test\/\S+/.exec(enviados[0].texto)?.[0];
    const token = enlace?.split("/").pop() ?? "";
    expect(enlace).toBe(`https://turnoya.test/${A.slug}/cita/${token}`);
    expect(token).not.toBe(cita.token);

    function peticion(tokenPeticion: string) {
      return gestionar(
        new NextRequest(`http://localhost/api/publico/${A.slug}/gestion`, {
          method: "POST",
          headers: { "x-forwarded-for": "203.0.113.7" },
          body: JSON.stringify({ accion: "cancelar", token: tokenPeticion }),
        }),
        { params: Promise.resolve({ slug: A.slug }) },
      );
    }
    expect((await peticion(token)).status).toBe(200);
    expect((await leer(cita.id)).estado).toBe("cancelada");
    for (let intento = 2; intento <= 10; intento += 1) {
      expect((await peticion(hashToken())).status).toBe(404);
    }
    const bloqueada = await peticion(hashToken());
    expect(bloqueada.status).toBe(429);
    expect(Number(bloqueada.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("aislamiento de los avisos", () => {
  it("solo el dueño del negocio los lee y solo puede marcarlos como vistos", async () => {
    const cita = await reservar();
    await cancelar(cita.token);
    const consulta = sql`select id from public.notifications where appointment_id = ${cita.id}::uuid`;
    expect(
      await conUsuario(A.usuario, (base) => consultar(base, consulta)),
    ).toHaveLength(1);
    expect(
      await conUsuario(B.usuario, (base) => consultar(base, consulta)),
    ).toHaveLength(0);
    await conUsuario(B.usuario, (base) =>
      base.execute(sql`update public.notifications set leida_en = now()`),
    );
    const [fila] = await filasMigracion<{ leida_en: Date | null }>(
      db()`select leida_en from public.notifications where appointment_id = ${cita.id}::uuid`,
    );
    expect(fila.leida_en).toBeNull();
    await esperarCodigoError(
      conUsuario(A.usuario, (base) =>
        base.execute(
          sql`update public.notifications set tipo = 'reprogramada'`,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conAnonimo((base) => base.execute(consulta)),
      "42501",
    );
  });
});
