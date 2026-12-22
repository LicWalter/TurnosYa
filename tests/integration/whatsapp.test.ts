import { randomUUID } from "node:crypto";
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
import { POST as recibirWebhook } from "@/app/api/webhooks/whatsapp/route";
import { procesarRecordatoriosPendientes } from "@/features/recordatorios/procesar";
import { crearReservaPublica } from "@/features/reservas/reserva";
import { conAnonimo, conRecordatorios, conWebhooks } from "@/lib/db/tenant";
import type { AdaptadorCorreo, CorreoSalida } from "@/lib/email";
import {
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  sumarDiasFechaLocal,
} from "@/lib/fechas";
import {
  firmarCuerpoWhatsapp,
  type AdaptadorWhatsapp,
  type MensajeWhatsapp,
  type ResultadoEnvioWhatsapp,
} from "@/lib/whatsapp";
import {
  conectarMigracion,
  crearUsuarioAuth,
  esperarCodigoError,
  filasMigracion,
  hashToken,
  telefonoColombiano,
} from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const SECRETO = "secreto-app-integracion";
const MINUTO = 60_000;

type Plan = "gratis" | "basico" | "pro";

interface Fixture {
  usuario: string;
  negocio: string;
  miembro: string;
  servicio: string;
  slug: string;
}

function crearFixture(sufijo: string): Fixture {
  return {
    usuario: randomUUID(),
    negocio: randomUUID(),
    miembro: randomUUID(),
    servicio: randomUUID(),
    slug: `whatsapp-${sufijo}-${runId}`,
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

function inicioFuturo(hora = "10:00"): string {
  const fecha = sumarDiasFechaLocal(fechaLocalBogota(new Date()), 4);
  const valor = fecha ? fechaLocalHoraBogotaAUtc(fecha, hora) : null;
  if (!valor) {
    throw new Error("Fecha de prueba inválida.");
  }
  return valor.toISOString();
}

interface FilaRecordatorio extends Record<string, unknown> {
  canal: string;
  tipo: string;
  estado: string;
  intentos: number;
  programado_para: Date;
  proximo_intento: Date | null;
  ultimo_error: string | null;
}

interface FilaCita extends Record<string, unknown> {
  id: string;
  estado: string;
  respuesta_cliente: string | null;
  respondido_en: Date | null;
}

async function recordatorios(citaId: string): Promise<FilaRecordatorio[]> {
  return filasMigracion<FilaRecordatorio>(db()`
    select canal, tipo, estado, intentos, programado_para, proximo_intento,
           ultimo_error
      from public.reminders
     where appointment_id = ${citaId}::uuid
     order by canal desc, programado_para, tipo
  `);
}

async function leerCita(id: string): Promise<FilaCita> {
  const filas = await filasMigracion<FilaCita>(db()`
    select id, estado, respuesta_cliente, respondido_en
      from public.appointments where id = ${id}::uuid
  `);
  return filas[0];
}

async function fijarPlan(plan: Plan, negocio = A.negocio): Promise<void> {
  await db()`update public.subscriptions set plan = ${plan} where business_id = ${negocio}::uuid`;
}

async function reservar(
  opciones: {
    fixture?: Fixture;
    correo?: string;
    whatsapp?: boolean;
    hora?: string;
  } = {},
): Promise<string> {
  const fixture = opciones.fixture ?? A;
  const telefono = telefonoColombiano();
  const resultado = await crearReservaPublica(
    fixture.slug,
    {
      servicioId: fixture.servicio,
      miembroId: null,
      inicio: inicioFuturo(opciones.hora),
      cliente: {
        nombre: "Cliente WhatsApp",
        telefono,
        correo: opciones.correo ?? "respaldo@ejemplo.test",
        autorizaDatos: true,
        autorizaWhatsapp: opciones.whatsapp ?? true,
      },
      idempotencia: `idem-${randomUUID()}`,
    },
    hashToken(),
  );
  if (!resultado.ok) {
    throw new Error(`La reserva falló: ${resultado.codigo}`);
  }
  const filas = await filasMigracion<{ id: string }>(db()`
    select a.id from public.appointments a
      join public.customers c on c.id = a.customer_id
     where a.business_id = ${fixture.negocio}::uuid and c.telefono = ${telefono}
  `);
  return filas[0].id;
}

function adaptadores(respuesta: ResultadoEnvioWhatsapp): {
  whatsapp: MensajeWhatsapp[];
  correos: CorreoSalida[];
  opciones: {
    adaptador: AdaptadorCorreo;
    adaptadorWhatsapp: AdaptadorWhatsapp;
  };
} {
  const whatsapp: MensajeWhatsapp[] = [];
  const correos: CorreoSalida[] = [];
  return {
    whatsapp,
    correos,
    opciones: {
      adaptador: {
        async enviar(mensaje) {
          correos.push(mensaje);
          return { ok: true, modoPrueba: true, id: null };
        },
      },
      adaptadorWhatsapp: {
        async enviar(mensaje) {
          whatsapp.push(mensaje);
          return respuesta;
        },
      },
    },
  };
}

const EXITO: ResultadoEnvioWhatsapp = { ok: true, modoPrueba: true, id: null };

/** Envía la confirmación con un adaptador falso y devuelve sus botones. */
async function enviarYObtenerBotones(): Promise<{
  confirmar: string;
  cancelar: string;
}> {
  const falso = adaptadores(EXITO);
  await procesarRecordatoriosPendientes({
    ahora: new Date(Date.now() + 1_000),
    ...falso.opciones,
  });
  expect(falso.whatsapp).toHaveLength(1);
  const [confirmar, cancelar] = falso.whatsapp[0].botones;
  return { confirmar: confirmar.id, cancelar: cancelar.id };
}

function eventoId(): string {
  return `wamid.${runId}.${randomUUID()}`;
}

async function tocarBoton(
  payload: string,
  id = eventoId(),
): Promise<Record<string, unknown>> {
  const cuerpo = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id,
                  from: "573001234567",
                  type: "button",
                  button: { payload, text: "Botón" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const respuesta = await recibirWebhook(
    new NextRequest("http://localhost/api/webhooks/whatsapp", {
      method: "POST",
      body: cuerpo,
      headers: { "x-hub-signature-256": firmarCuerpoWhatsapp(cuerpo, SECRETO) },
    }),
  );
  expect(respuesta.status).toBe(200);
  return (await respuesta.json()) as Record<string, unknown>;
}

async function limpiar(): Promise<void> {
  await db()`delete from public.webhook_events where proveedor = 'whatsapp' and event_id like ${`wamid.${runId}.%`}`;
  for (const tabla of [
    "rate_limits",
    "appointment_tokens",
    "reminders",
    "appointments",
    "customers",
  ]) {
    await db()`delete from public.${db()(tabla)} where business_id = any(${negocios}::uuid[])`;
  }
}

beforeAll(async () => {
  conexion = conectarMigracion();
  for (const f of [A, B]) {
    await crearUsuarioAuth(db(), f.usuario, `${f.slug}@ejemplo.test`);
    await db()`insert into public.businesses (id, nombre, slug, slot_interval_min, min_advance_min, max_advance_days)
      values (${f.negocio}::uuid, ${`Estudio ${f.slug}`}, ${f.slug}, 15, 0, 60)`;
    await db()`insert into public.subscriptions (business_id, plan, estado) values (${f.negocio}::uuid, 'pro', 'activa')`;
    await db()`insert into public.members (id, business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion)
      values (${f.miembro}::uuid, ${f.negocio}::uuid, ${f.usuario}::uuid, 'owner', 'Profesional', true, true, 'aceptada')`;
    await db()`insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
      values (${f.servicio}::uuid, ${f.negocio}::uuid, 'Corte', 30, 5000000, true)`;
    await db()`insert into public.member_services (business_id, member_id, service_id)
      values (${f.negocio}::uuid, ${f.miembro}::uuid, ${f.servicio}::uuid)`;
    await db()`insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
      select ${f.negocio}::uuid, ${f.miembro}::uuid, dia, '00:00'::time, '23:59'::time from generate_series(0, 6) as dia`;
  }
});

beforeEach(async () => {
  vi.stubEnv("WHATSAPP_ENABLED", "true");
  vi.stubEnv("WHATSAPP_APP_SECRET", SECRETO);
  await limpiar();
  await fijarPlan("pro");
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

describe("canal programado al reservar", () => {
  it.each([
    { plan: "basico", whatsapp: true, canal: "whatsapp" },
    { plan: "pro", whatsapp: true, canal: "whatsapp" },
    { plan: "gratis", whatsapp: true, canal: "correo" },
    { plan: "pro", whatsapp: false, canal: "correo" },
  ] as const)(
    "plan $plan con consentimiento=$whatsapp usa solo $canal",
    async ({ plan, whatsapp, canal }) => {
      await fijarPlan(plan);
      const cita = await reservar({ whatsapp });
      const filas = await recordatorios(cita);
      expect(filas.map((f) => f.tipo)).toEqual(["confirmacion", "24h", "2h"]);
      expect(filas.every((f) => f.canal === canal)).toBe(true);
    },
  );
});

describe("envío por WhatsApp y correo de respaldo", () => {
  it("un envío exitoso no crea correo de respaldo", async () => {
    const cita = await reservar();
    const falso = adaptadores(EXITO);
    const resumen = await procesarRecordatoriosPendientes({
      ahora: new Date(inicioFuturo()),
      ...falso.opciones,
    });
    expect(resumen).toMatchObject({ enviados: 3, respaldos: 0, errores: 0 });
    const filas = await recordatorios(cita);
    expect(filas).toHaveLength(3);
    expect(filas.every((f) => f.estado === "enviado")).toBe(true);
    expect(falso.correos).toHaveLength(0);
  });

  it("un fallo definitivo programa el correo y la siguiente corrida lo envía", async () => {
    const cita = await reservar();
    const falso = adaptadores({
      ok: false,
      codigo: "error_http_400",
      reintentable: false,
    });
    const ahora = new Date(Date.now() + 1_000);
    expect(
      await procesarRecordatoriosPendientes({ ahora, ...falso.opciones }),
    ).toMatchObject({ fallidos: 1, respaldos: 1, errores: 0 });
    const filas = await recordatorios(cita);
    expect(
      filas.find((f) => f.canal === "whatsapp" && f.tipo === "confirmacion"),
    ).toMatchObject({ estado: "fallido", ultimo_error: "error_http_400" });
    const respaldo = filas.find((f) => f.canal === "correo");
    expect(respaldo).toMatchObject({
      tipo: "confirmacion",
      estado: "programado",
    });
    expect(new Date(respaldo!.programado_para).getTime()).toBe(ahora.getTime());

    expect(
      await procesarRecordatoriosPendientes({ ahora, ...falso.opciones }),
    ).toMatchObject({ reclamados: 1, enviados: 1 });
    expect(falso.correos.map((c) => c.para)).toEqual(["respaldo@ejemplo.test"]);
  });

  it("reintenta a 5, 15 y 60 min y respalda solo tras el cuarto intento", async () => {
    const cita = await reservar();
    const falso = adaptadores({
      ok: false,
      codigo: "error_http_503",
      reintentable: true,
    });
    let ahora = new Date(Date.now() + 1_000);
    for (const espera of [5, 15, 60]) {
      expect(
        await procesarRecordatoriosPendientes({ ahora, ...falso.opciones }),
      ).toMatchObject({ reintentos: 1, respaldos: 0 });
      const fila = (await recordatorios(cita)).find(
        (f) => f.tipo === "confirmacion",
      );
      ahora = new Date(ahora.getTime() + espera * MINUTO);
      expect(new Date(fila!.proximo_intento!).getTime()).toBe(ahora.getTime());
    }
    expect(
      await procesarRecordatoriosPendientes({ ahora, ...falso.opciones }),
    ).toMatchObject({ reintentos: 0, fallidos: 1, respaldos: 1 });
    expect(falso.whatsapp).toHaveLength(4);
  });

  it("sin correo un fallo definitivo no crea respaldo", async () => {
    const cita = await reservar({ correo: "" });
    const falso = adaptadores({
      ok: false,
      codigo: "error_http_400",
      reintentable: false,
    });
    expect(
      await procesarRecordatoriosPendientes({
        ahora: new Date(Date.now() + 1_000),
        ...falso.opciones,
      }),
    ).toMatchObject({ fallidos: 1, respaldos: 0, errores: 0 });
    expect(await recordatorios(cita)).toHaveLength(3);
  });

  it("con WHATSAPP_ENABLED=false todo sale por correo", async () => {
    vi.stubEnv("WHATSAPP_ENABLED", "false");
    const cita = await reservar();
    const falso = adaptadores(EXITO);
    const ahora = new Date(Date.now() + 1_000);
    expect(
      await procesarRecordatoriosPendientes({ ahora, ...falso.opciones }),
    ).toMatchObject({ omitidos: 1, respaldos: 1 });
    await procesarRecordatoriosPendientes({ ahora, ...falso.opciones });
    expect(falso.whatsapp).toHaveLength(0);
    expect(falso.correos).toHaveLength(1);
    expect(
      (await recordatorios(cita)).find(
        (f) => f.canal === "whatsapp" && f.tipo === "confirmacion",
      ),
    ).toMatchObject({
      estado: "omitido",
      ultimo_error: "whatsapp_deshabilitado",
    });
  });
});

describe("botones recibidos por el webhook", () => {
  it("Confirmar registra la respuesta una sola vez aunque Meta repita el evento", async () => {
    const cita = await reservar();
    const { confirmar } = await enviarYObtenerBotones();
    const id = eventoId();
    expect(await tocarBoton(confirmar, id)).toMatchObject({
      procesados: 1,
      repetidos: 0,
      ignorados: 0,
    });
    const primera = await leerCita(cita);
    expect(primera).toMatchObject({
      estado: "confirmada",
      respuesta_cliente: "confirmada",
    });
    expect(primera.respondido_en).not.toBeNull();

    expect(await tocarBoton(confirmar, id)).toMatchObject({
      procesados: 0,
      repetidos: 1,
    });
    expect(await leerCita(cita)).toEqual(primera);

    const eventos = await filasMigracion<{ payload: unknown }>(
      db()`select payload from public.webhook_events where event_id = ${id}`,
    );
    expect(eventos).toEqual([
      { payload: { tipo: "button", accion: "confirmar" } },
    ]);
  });

  it("Cancelar libera el horario, anula el aviso de 2 h y no se revierte", async () => {
    const cita = await reservar();
    const { confirmar, cancelar } = await enviarYObtenerBotones();
    await tocarBoton(cancelar);
    expect(await leerCita(cita)).toMatchObject({
      estado: "cancelada",
      respuesta_cliente: "cancelada",
    });
    const filas = await recordatorios(cita);
    expect(filas.map((f) => [f.tipo, f.estado])).toEqual([
      ["confirmacion", "enviado"],
      ["24h", "cancelado"],
      ["2h", "cancelado"],
    ]);

    // El mismo horario vuelve a estar disponible para otra persona.
    expect(await reservar()).not.toBe(cita);

    expect(await tocarBoton(confirmar)).toMatchObject({ ignorados: 1 });
    expect((await leerCita(cita)).estado).toBe("cancelada");
  });

  it("un token desconocido o vencido no modifica la cita", async () => {
    const cita = await reservar();
    const { cancelar } = await enviarYObtenerBotones();
    expect(await tocarBoton(`cancelar:${hashToken()}`)).toMatchObject({
      ignorados: 1,
    });
    await db()`update public.appointment_tokens
      set creado_en = now() - interval '2 days', expira_en = now() - interval '1 day'
      where appointment_id = ${cita}::uuid`;
    expect(await tocarBoton(cancelar)).toMatchObject({ ignorados: 1 });
    expect(await leerCita(cita)).toMatchObject({
      estado: "confirmada",
      respuesta_cliente: null,
    });
  });

  it("el token de un negocio solo afecta su propia cita", async () => {
    const citaA = await reservar();
    const { cancelar } = await enviarYObtenerBotones();
    const citaB = await reservar({ fixture: B });
    await tocarBoton(cancelar);
    expect((await leerCita(citaA)).estado).toBe("cancelada");
    expect((await leerCita(citaB)).estado).toBe("confirmada");
  });
});

describe("privilegios de los roles internos", () => {
  it("cada función queda reservada a su worker y sin acceso a tablas", async () => {
    const funciones = {
      webhook:
        "public.procesar_evento_whatsapp(text,text,jsonb,text,text,timestamptz)",
      reclamar: "public.reclamar_recordatorios(timestamptz,integer)",
      respaldo: "public.programar_correo_respaldo(uuid,timestamptz)",
      token: "public.registrar_token_whatsapp(uuid,text,timestamptz)",
    };
    for (const [clave, firma] of Object.entries(funciones)) {
      const filas = await filasMigracion<{ rol: string; puede: boolean }>(db()`
        select rol, has_function_privilege(rol, ${firma}, 'EXECUTE') as puede
          from unnest(array['anon','authenticated','app_runtime','recordatorios_worker','webhooks_worker']) as rol
      `);
      expect(filas.filter((f) => f.puede).map((f) => f.rol)).toEqual([
        clave === "webhook" ? "webhooks_worker" : "recordatorios_worker",
      ]);
    }
    const tablas = await filasMigracion<{ puede: boolean }>(db()`
      select has_table_privilege('webhooks_worker', 'public.' || tabla, 'SELECT,INSERT,UPDATE,DELETE') as puede
        from unnest(array['webhook_events','appointments','reminders','appointment_tokens']) as tabla
    `);
    expect(tablas.every((t) => !t.puede)).toBe(true);
  });

  it("los roles equivocados reciben permiso denegado", async () => {
    const evento = sql`select public.procesar_evento_whatsapp('x', 'button', '{}'::jsonb, null, null, now())`;
    await esperarCodigoError(
      conAnonimo((base) => base.execute(evento)),
      "42501",
    );
    await esperarCodigoError(
      conRecordatorios((base) => base.execute(evento)),
      "42501",
    );
    await esperarCodigoError(
      conWebhooks((base) =>
        base.execute(
          sql`select * from public.reclamar_recordatorios(now(), 1)`,
        ),
      ),
      "42501",
    );
    await esperarCodigoError(
      conWebhooks((base) =>
        base.execute(sql`select id from public.appointments limit 1`),
      ),
      "42501",
    );
  });
});
