import { createHash, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as obtenerCalendario } from "@/app/api/citas/[token]/calendario/route";
import { POST as crearReservaHttp } from "@/app/api/publico/[slug]/reservas/route";
import { obtenerCitaPublicaPorToken } from "@/features/reservas/reserva";
import { crearReservaPublica } from "@/features/reservas/reserva";
import {
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  sumarDiasFechaLocal,
} from "@/lib/fechas";
import { conectarMigracion, crearUsuarioAuth, filasMigracion } from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

const ids = {
  usuarios: {
    a1: randomUUID(),
    a2: randomUUID(),
    a3: randomUUID(),
    a4: randomUUID(),
    q1: randomUUID(),
    b1: randomUUID(),
  },
  negocios: {
    a: randomUUID(),
    q: randomUUID(),
    b: randomUUID(),
  },
  miembros: {
    a1: randomUUID(),
    a2: randomUUID(),
    a3: randomUUID(),
    a4: randomUUID(),
    q1: randomUUID(),
    b1: randomUUID(),
  },
  suscripciones: {
    a: randomUUID(),
    q: randomUUID(),
    b: randomUUID(),
  },
  servicios: {
    a: randomUUID(),
    aInactivo: randomUUID(),
    q: randomUUID(),
    b: randomUUID(),
  },
  clienteQ: randomUUID(),
};

const datos = {
  slugs: {
    a: `reservas-a-${runId}`,
    q: `reservas-q-${runId}`,
    b: `reservas-b-${runId}`,
  },
  nombreNegocioA: `Estudio Reservas A ${runId}`,
  nombreNegocioQ: `Estudio Cupo Q ${runId}`,
  nombreNegocioB: `Estudio Ajeno B ${runId}`,
  nombreServicioA: "Corte Reserva A",
  nombreServicioQ: "Corte Cupo Q",
  nombreServicioB: "Corte Ajeno B",
  precioA: 5000000,
  duracionA: 30,
};

let sqlMigracion: Sql | undefined;
let clienteRuntime: Sql | undefined;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
}

function runtime(): Sql {
  if (!clienteRuntime) {
    throw new Error("La conexión de runtime no está inicializada.");
  }
  return clienteRuntime;
}

function nuevoClienteRuntime(): Sql {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("Falta DATABASE_URL para las pruebas de integración.");
  }
  return postgres(url, { max: 1, prepare: false, ssl: "require" });
}

const hoyLocal = fechaLocalBogota(new Date());

if (!hoyLocal) {
  throw new Error("No se pudo calcular la fecha local de Bogotá.");
}

function fechaLocal(dias: number): string {
  const fecha = sumarDiasFechaLocal(hoyLocal, dias);
  if (!fecha) {
    throw new Error("Fecha local inválida en la prueba.");
  }
  return fecha;
}

function instante(fecha: string, hora: string): string {
  const valor = fechaLocalHoraBogotaAUtc(fecha, hora);
  if (!valor) {
    throw new Error(`Hora local inválida en la prueba: ${hora}`);
  }
  return valor.toISOString();
}

function claveUnica(): string {
  return createHash("sha256").update(randomUUID()).digest("hex");
}

function idempotenciaUnica(): string {
  return `idem-${randomUUID()}`;
}

interface EntradaRpc {
  slug: string;
  servicioId: string;
  miembroId: string | null;
  inicio: string;
  nombre: string;
  telefono: string;
  correo: string | null;
  autorizaDatos: boolean;
  autorizaWhatsapp: boolean;
  idempotencia: string;
  claveLimite: string;
}

function entradaBase(overrides: Partial<EntradaRpc> = {}): EntradaRpc {
  return {
    slug: datos.slugs.a,
    servicioId: ids.servicios.a,
    miembroId: null,
    inicio: instante(fechaLocal(4), "10:00"),
    nombre: "Cliente Reserva",
    telefono: "+573001112233",
    correo: "cliente@ejemplo.test",
    autorizaDatos: true,
    autorizaWhatsapp: false,
    idempotencia: idempotenciaUnica(),
    claveLimite: claveUnica(),
    ...overrides,
  };
}

interface CitaRpc {
  inicio: string;
  fin: string;
  estado: string;
  servicio: string;
  duracionMin: number;
  precioCentavos: number;
  profesional: string;
  negocio: string;
}

interface RespuestaRpc {
  ok?: boolean;
  codigo?: string;
  reintentarEnSegundos?: number;
  repetida?: boolean;
  cita?: CitaRpc;
  tokenConfirmacion?: string;
  expiraEn?: string;
}

async function llamarRpc(
  cliente: Sql,
  entrada: EntradaRpc,
): Promise<RespuestaRpc> {
  const filas = await cliente.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ role: "anon" })}, true)`;
    await tx.unsafe("set local role anon");
    return tx<{ datos: RespuestaRpc }[]>`
      select public.crear_reserva_publica(
        ${entrada.slug}::text,
        ${entrada.servicioId}::uuid,
        ${entrada.miembroId}::uuid,
        ${entrada.inicio}::timestamptz,
        ${entrada.nombre}::text,
        ${entrada.telefono}::text,
        ${entrada.correo}::text,
        ${entrada.autorizaDatos}::boolean,
        ${entrada.autorizaWhatsapp}::boolean,
        ${entrada.idempotencia}::text,
        ${entrada.claveLimite}::text
      ) as datos
    `;
  });
  const datosRpc = filas[0]?.datos;
  if (!datosRpc) {
    throw new Error("La RPC crear_reserva_publica no devolvió datos.");
  }
  return datosRpc;
}

async function limpiarNegocioA(): Promise<void> {
  const db = sqlMig();
  await db`delete from public.rate_limits where business_id = ${ids.negocios.a}::uuid`;
  await db`delete from public.appointment_tokens where business_id = ${ids.negocios.a}::uuid`;
  await db`delete from public.reminders where business_id = ${ids.negocios.a}::uuid`;
  await db`delete from public.appointments where business_id = ${ids.negocios.a}::uuid`;
  await db`delete from public.customers where business_id = ${ids.negocios.a}::uuid`;
}

beforeAll(async () => {
  sqlMigracion = conectarMigracion();
  clienteRuntime = nuevoClienteRuntime();
  const db = sqlMig();

  for (const [nombre, id] of Object.entries(ids.usuarios)) {
    await crearUsuarioAuth(db, id, `reservas-${nombre}-${runId}@ejemplo.test`);
  }

  await db`
    insert into public.businesses (
      id, nombre, slug, slot_interval_min, min_advance_min, max_advance_days
    )
    values
      (${ids.negocios.a}::uuid, ${datos.nombreNegocioA}, ${datos.slugs.a}, 15, 0, 60),
      (${ids.negocios.q}::uuid, ${datos.nombreNegocioQ}, ${datos.slugs.q}, 15, 0, 60),
      (${ids.negocios.b}::uuid, ${datos.nombreNegocioB}, ${datos.slugs.b}, 15, 0, 60)
  `;

  await db`
    insert into public.subscriptions (id, business_id, plan, estado)
    values
      (${ids.suscripciones.a}::uuid, ${ids.negocios.a}::uuid, 'pro', 'activa'),
      (${ids.suscripciones.q}::uuid, ${ids.negocios.q}::uuid, 'gratis', 'prueba'),
      (${ids.suscripciones.b}::uuid, ${ids.negocios.b}::uuid, 'pro', 'activa')
  `;

  await db`
    insert into public.members (
      id, business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion
    )
    values
      (${ids.miembros.a1}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.a1}::uuid, 'owner', 'Ana Activa', true, true, 'aceptada'),
      (${ids.miembros.a2}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.a2}::uuid, 'staff', 'Beto Activo', true, true, 'aceptada'),
      (${ids.miembros.a3}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.a3}::uuid, 'staff', 'Carla Inactiva', false, true, 'aceptada'),
      (${ids.miembros.a4}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.a4}::uuid, 'staff', 'Diego No Atendible', true, false, 'aceptada'),
      (${ids.miembros.q1}::uuid, ${ids.negocios.q}::uuid, ${ids.usuarios.q1}::uuid, 'owner', 'Quique Cupo', true, true, 'aceptada'),
      (${ids.miembros.b1}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.b1}::uuid, 'owner', 'Elena Ajena', true, true, 'aceptada')
  `;

  await db`
    insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
    values
      (${ids.servicios.a}::uuid, ${ids.negocios.a}::uuid, ${datos.nombreServicioA}, 30, ${datos.precioA}, true),
      (${ids.servicios.aInactivo}::uuid, ${ids.negocios.a}::uuid, 'Servicio Oculto A', 30, 4000000, false),
      (${ids.servicios.q}::uuid, ${ids.negocios.q}::uuid, ${datos.nombreServicioQ}, 30, 4000000, true),
      (${ids.servicios.b}::uuid, ${ids.negocios.b}::uuid, ${datos.nombreServicioB}, 30, 6000000, true)
  `;

  await db`
    insert into public.member_services (business_id, member_id, service_id)
    values
      (${ids.negocios.a}::uuid, ${ids.miembros.a1}::uuid, ${ids.servicios.a}::uuid),
      (${ids.negocios.a}::uuid, ${ids.miembros.a2}::uuid, ${ids.servicios.a}::uuid),
      (${ids.negocios.a}::uuid, ${ids.miembros.a3}::uuid, ${ids.servicios.a}::uuid),
      (${ids.negocios.a}::uuid, ${ids.miembros.a4}::uuid, ${ids.servicios.a}::uuid),
      (${ids.negocios.q}::uuid, ${ids.miembros.q1}::uuid, ${ids.servicios.q}::uuid),
      (${ids.negocios.b}::uuid, ${ids.miembros.b1}::uuid, ${ids.servicios.b}::uuid)
  `;

  for (const [negocioId, miembroId] of [
    [ids.negocios.a, ids.miembros.a1],
    [ids.negocios.a, ids.miembros.a2],
    [ids.negocios.a, ids.miembros.a3],
    [ids.negocios.a, ids.miembros.a4],
    [ids.negocios.q, ids.miembros.q1],
    [ids.negocios.b, ids.miembros.b1],
  ] as const) {
    await db`
      insert into public.working_hours (
        business_id, member_id, dia_semana, hora_inicio, hora_fin
      )
      select ${negocioId}::uuid, ${miembroId}::uuid, dia, '09:00'::time, '17:00'::time
      from generate_series(0, 6) as dia
    `;
  }

  await db`
    insert into public.time_off (business_id, member_id, inicio, fin, motivo)
    values (
      ${ids.negocios.a}::uuid,
      ${ids.miembros.a2}::uuid,
      ${instante(fechaLocal(7), "15:00")}::timestamptz,
      ${instante(fechaLocal(7), "16:00")}::timestamptz,
      'Bloqueo de prueba'
    )
  `;

  await db`
    insert into public.customers (id, business_id, nombre, telefono)
    values (
      ${ids.clienteQ}::uuid, ${ids.negocios.q}::uuid,
      'Cliente Cupo Q', '+573001119999'
    )
  `;
});

beforeEach(async () => {
  await limpiarNegocioA();
});

afterAll(async () => {
  if (!sqlMigracion) {
    return;
  }
  try {
    const negocios = [ids.negocios.a, ids.negocios.q, ids.negocios.b];
    await sqlMigracion`delete from public.rate_limits where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.appointment_tokens where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.reminders where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.appointments where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.member_services where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.working_hours where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.time_off where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.customers where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.services where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.subscriptions where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.members where business_id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from public.businesses where id = any(${negocios}::uuid[])`;
    await sqlMigracion`delete from auth.users where id = any(${Object.values(ids.usuarios)}::uuid[])`;
  } finally {
    if (clienteRuntime) {
      await clienteRuntime.end();
      clienteRuntime = undefined;
    }
    await sqlMigracion.end();
    sqlMigracion = undefined;
  }
});

describe("crear_reserva_publica: creación y validaciones", () => {
  it("crea una cita confirmada con snapshot, cliente normalizado y token aleatorio", async () => {
    const inicio = instante(fechaLocal(4), "10:00");
    const idempotencia = idempotenciaUnica();
    const claveLimite = claveUnica();
    const solicitud = {
      servicioId: ids.servicios.a,
      miembroId: null,
      inicio,
      cliente: {
        nombre: "  Cliente Secreto Reserva  ",
        telefono: "300 111 2233",
        correo: "  Cliente@Ejemplo.TEST  ",
        autorizaDatos: true,
        autorizaWhatsapp: false,
      },
      idempotencia,
    };

    const resultado = await crearReservaPublica(
      datos.slugs.a,
      solicitud,
      claveLimite,
    );
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) {
      return;
    }
    expect(resultado.repetida).toBe(false);
    expect(resultado.tokenConfirmacion).toMatch(/^[0-9a-f]{64}$/);
    expect(new Date(resultado.expiraEn).getTime()).toBeGreaterThan(Date.now());
    expect(resultado.cita).toMatchObject({
      estado: "confirmada",
      servicio: datos.nombreServicioA,
      duracionMin: 30,
      precioCentavos: datos.precioA,
      negocio: datos.nombreNegocioA,
    });
    expect(new Date(resultado.cita.inicio).toISOString()).toBe(inicio);
    expect([ids.miembros.a1, ids.miembros.a2]).toContain(
      resultado.cita.profesional === "Ana Activa"
        ? ids.miembros.a1
        : ids.miembros.a2,
    );
    expect(JSON.stringify(resultado)).not.toContain("3001112233");
    expect(JSON.stringify(resultado)).not.toContain("Cliente@Ejemplo.TEST");
    expect(JSON.stringify(resultado)).not.toContain("Cliente Secreto Reserva");

    const [cliente] = await filasMigracion<{
      nombre: string;
      telefono: string;
      correo: string;
      autoriza_datos: boolean;
      autoriza_whatsapp: boolean;
    }>(
      sqlMig()`
        select nombre, telefono, correo, autoriza_datos, autoriza_whatsapp
        from public.customers
        where business_id = ${ids.negocios.a}::uuid
          and telefono = '+573001112233'
      `,
    );
    expect(cliente).toEqual({
      nombre: "Cliente Secreto Reserva",
      telefono: "+573001112233",
      correo: "cliente@ejemplo.test",
      autoriza_datos: true,
      autoriza_whatsapp: false,
    });

    const [cita] = await filasMigracion<{
      estado: string;
      origen: string;
      servicio_nombre: string;
      duracion_min: number;
      precio_centavos: number;
      member_id: string;
    }>(
      sqlMig()`
        select estado, origen, servicio_nombre, duracion_min, precio_centavos, member_id
        from public.appointments
        where business_id = ${ids.negocios.a}::uuid
          and idempotency_key = ${idempotencia}
      `,
    );
    expect(cita).toMatchObject({
      estado: "confirmada",
      origen: "publico",
      servicio_nombre: datos.nombreServicioA,
      duracion_min: 30,
      precio_centavos: datos.precioA,
    });
    expect([ids.miembros.a1, ids.miembros.a2]).toContain(cita?.member_id);

    // El snapshot de la cita no cambia si luego se edita el servicio.
    await sqlMig()`
      update public.services set precio_centavos = 9999999
      where id = ${ids.servicios.a}::uuid
    `;
    try {
      const [snapshot] = await filasMigracion<{ precio_centavos: number }>(
        sqlMig()`
          select precio_centavos from public.appointments
          where business_id = ${ids.negocios.a}::uuid
            and idempotency_key = ${idempotencia}
        `,
      );
      expect(snapshot?.precio_centavos).toBe(datos.precioA);
    } finally {
      await sqlMig()`
        update public.services set precio_centavos = ${datos.precioA}
        where id = ${ids.servicios.a}::uuid
      `;
    }

    const [token] = await filasMigracion<{
      token_hash: string;
      proposito: string;
    }>(
      sqlMig()`
        select token_hash, proposito
        from public.appointment_tokens
        where business_id = ${ids.negocios.a}::uuid
      `,
    );
    const hashEsperado = createHash("sha256")
      .update(resultado.tokenConfirmacion)
      .digest("hex");
    expect(token).toEqual({
      token_hash: hashEsperado,
      proposito: "confirmacion",
    });
    expect(token?.token_hash).not.toBe(resultado.tokenConfirmacion);
  });

  it("rechaza datos de cliente, consentimiento, servicio y profesional inválidos", async () => {
    const base = () => entradaBase();

    expect(
      await llamarRpc(runtime(), { ...base(), autorizaDatos: false }),
    ).toMatchObject({ ok: false, codigo: "consentimiento_requerido" });
    expect(
      await llamarRpc(runtime(), { ...base(), telefono: "300123" }),
    ).toMatchObject({ ok: false, codigo: "telefono_invalido" });
    expect(
      await llamarRpc(runtime(), { ...base(), nombre: "   " }),
    ).toMatchObject({ ok: false, codigo: "datos_invalidos" });
    expect(
      await llamarRpc(runtime(), { ...base(), correo: "correo-invalido" }),
    ).toMatchObject({ ok: false, codigo: "datos_invalidos" });
    expect(
      await llamarRpc(runtime(), { ...base(), idempotencia: "corta" }),
    ).toMatchObject({ ok: false, codigo: "datos_invalidos" });
    expect(
      await llamarRpc(runtime(), { ...base(), claveLimite: "no-es-hash" }),
    ).toMatchObject({ ok: false, codigo: "datos_invalidos" });

    expect(
      await llamarRpc(runtime(), {
        ...base(),
        servicioId: ids.servicios.aInactivo,
      }),
    ).toMatchObject({ ok: false, codigo: "servicio_no_disponible" });
    expect(
      await llamarRpc(runtime(), { ...base(), servicioId: ids.servicios.b }),
    ).toMatchObject({ ok: false, codigo: "servicio_no_disponible" });

    expect(
      await llamarRpc(runtime(), { ...base(), miembroId: ids.miembros.a3 }),
    ).toMatchObject({ ok: false, codigo: "profesional_no_disponible" });
    expect(
      await llamarRpc(runtime(), { ...base(), miembroId: ids.miembros.a4 }),
    ).toMatchObject({ ok: false, codigo: "profesional_no_disponible" });
    expect(
      await llamarRpc(runtime(), { ...base(), miembroId: ids.miembros.b1 }),
    ).toMatchObject({ ok: false, codigo: "profesional_no_disponible" });

    expect(
      await llamarRpc(runtime(), {
        ...base(),
        miembroId: ids.miembros.a1,
        inicio: instante(fechaLocal(4), "08:00"),
      }),
    ).toMatchObject({ ok: false, codigo: "horario_no_disponible" });
    expect(
      await llamarRpc(runtime(), {
        ...base(),
        miembroId: ids.miembros.a1,
        inicio: instante(fechaLocal(4), "10:07"),
      }),
    ).toMatchObject({ ok: false, codigo: "horario_no_disponible" });
    expect(
      await llamarRpc(runtime(), {
        ...base(),
        miembroId: ids.miembros.a1,
        inicio: instante(fechaLocal(-1), "10:00"),
      }),
    ).toMatchObject({ ok: false, codigo: "horario_no_disponible" });
    expect(
      await llamarRpc(runtime(), {
        ...base(),
        slug: datos.slugs.b,
        servicioId: ids.servicios.b,
        miembroId: ids.miembros.b1,
        inicio: instante(fechaLocal(4), "10:00"),
      }),
    ).toMatchObject({ ok: true });
  });

  it("respeta bloqueos de horario y asigna otro profesional con «cualquiera»", async () => {
    const inicioBloqueado = instante(fechaLocal(7), "15:00");
    const rechazo = await llamarRpc(runtime(), {
      ...entradaBase(),
      miembroId: ids.miembros.a2,
      inicio: inicioBloqueado,
    });
    expect(rechazo).toMatchObject({
      ok: false,
      codigo: "horario_no_disponible",
    });

    const asignado = await llamarRpc(runtime(), {
      ...entradaBase(),
      miembroId: null,
      inicio: inicioBloqueado,
      nombre: "Cliente Bloqueo",
    });
    expect(asignado.ok).toBe(true);
    expect(asignado.cita?.profesional).toBe("Ana Activa");
  });

  it("api pública responde 201 al crear, 200 al repetir idempotencia y guarda no-store", async () => {
    const inicio = instante(fechaLocal(8), "10:00");
    const cuerpo = {
      servicioId: ids.servicios.a,
      miembroId: null,
      inicio,
      cliente: {
        nombre: "Cliente HTTP",
        telefono: "300 222 3344",
        correo: "",
        autorizaDatos: true,
        autorizaWhatsapp: false,
      },
      idempotencia: idempotenciaUnica(),
    };
    const peticion = () =>
      new NextRequest(
        `http://localhost:3000/api/publico/${datos.slugs.a}/reservas`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.40",
          },
          body: JSON.stringify(cuerpo),
        },
      );
    const contexto = { params: Promise.resolve({ slug: datos.slugs.a }) };

    const primera = await crearReservaHttp(peticion(), contexto);
    expect(primera.status).toBe(201);
    expect(primera.headers.get("Cache-Control")).toBe("no-store");
    const primeraJson = (await primera.json()) as RespuestaRpc;
    expect(primeraJson.ok).toBe(true);
    expect(primeraJson.repetida).toBe(false);
    expect(primeraJson.tokenConfirmacion).toMatch(/^[0-9a-f]{64}$/);

    const segunda = await crearReservaHttp(peticion(), contexto);
    expect(segunda.status).toBe(200);
    const segundaJson = (await segunda.json()) as RespuestaRpc;
    expect(segundaJson.ok).toBe(true);
    expect(segundaJson.repetida).toBe(true);
    expect(segundaJson.cita).toEqual(primeraJson.cita);
  });

  it("la API responde 429 con Retry-After al superar el límite por IP/slug", async () => {
    const inicio = instante(fechaLocal(9), "10:00");
    const cuerpo = {
      servicioId: ids.servicios.aInactivo,
      miembroId: null,
      inicio,
      cliente: {
        nombre: "Cliente Límite",
        telefono: "300 333 4455",
        correo: "",
        autorizaDatos: true,
        autorizaWhatsapp: false,
      },
      idempotencia: idempotenciaUnica(),
    };
    const peticion = (ip: string, slug: string) =>
      new NextRequest(`http://localhost:3000/api/publico/${slug}/reservas`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": ip,
        },
        body: JSON.stringify(cuerpo),
      });
    const contexto = (slug: string) => ({
      params: Promise.resolve({ slug }),
    });

    for (let intento = 0; intento < 10; intento += 1) {
      const respuesta = await crearReservaHttp(
        peticion("203.0.113.77", datos.slugs.a),
        contexto(datos.slugs.a),
      );
      expect(respuesta.status).toBe(404);
    }

    const bloqueada = await crearReservaHttp(
      peticion("203.0.113.77", datos.slugs.a),
      contexto(datos.slugs.a),
    );
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.headers.get("Retry-After")).toBeTruthy();
    expect(Number(bloqueada.headers.get("Retry-After"))).toBeGreaterThan(0);
    const cuerpoBloqueada = (await bloqueada.json()) as RespuestaRpc;
    expect(cuerpoBloqueada.ok).toBe(false);
    expect(cuerpoBloqueada.codigo).toBe("demasiados_intentos");
    expect(cuerpoBloqueada.reintentarEnSegundos).toBeGreaterThan(0);

    const otraIp = await crearReservaHttp(
      peticion("203.0.113.78", datos.slugs.a),
      contexto(datos.slugs.a),
    );
    expect(otraIp.status).toBe(404);

    const otroSlug = await crearReservaHttp(
      peticion("203.0.113.77", datos.slugs.b),
      contexto(datos.slugs.b),
    );
    expect(otroSlug.status).not.toBe(429);
  });
});

describe("crear_reserva_publica: concurrencia e idempotencia", () => {
  it("dos o más intentos concurrentes sobre el mismo horario y profesional dejan exactamente uno", async () => {
    const inicio = instante(fechaLocal(4), "10:00");
    const clientes = [0, 1, 2].map(() => nuevoClienteRuntime());
    try {
      const resultados = await Promise.all(
        clientes.map((cliente, indice) =>
          llamarRpc(cliente, {
            ...entradaBase(),
            miembroId: ids.miembros.a1,
            inicio,
            nombre: `Cliente Concurrente ${indice}`,
            telefono: `+57300111${String(1000 + indice)}`,
            idempotencia: idempotenciaUnica(),
            claveLimite: claveUnica(),
          }),
        ),
      );
      const ganadoras = resultados.filter((resultado) => resultado.ok === true);
      const conflictos = resultados.filter(
        (resultado) =>
          resultado.ok === false && resultado.codigo === "conflicto_horario",
      );
      expect(ganadoras).toHaveLength(1);
      expect(conflictos).toHaveLength(2);

      const [fila] = await filasMigracion<{ total: number }>(
        sqlMig()`
          select count(*)::int as total
          from public.appointments
          where business_id = ${ids.negocios.a}::uuid
            and member_id = ${ids.miembros.a1}::uuid
            and inicio = ${inicio}::timestamptz
        `,
      );
      expect(fila?.total).toBe(1);
    } finally {
      await Promise.allSettled(clientes.map((cliente) => cliente.end()));
    }
  });

  it("«cualquiera» reparte entre profesionales elegibles y falla cuando ya no hay cupo", async () => {
    const inicio = instante(fechaLocal(5), "11:00");
    const clientes = [0, 1, 2].map(() => nuevoClienteRuntime());
    try {
      const resultados = await Promise.all(
        clientes.map((cliente, indice) =>
          llamarRpc(cliente, {
            ...entradaBase(),
            miembroId: null,
            inicio,
            nombre: `Cliente Cualquiera ${indice}`,
            telefono: `+57300122${String(2000 + indice)}`,
            idempotencia: idempotenciaUnica(),
            claveLimite: claveUnica(),
          }),
        ),
      );
      const ganadoras = resultados.filter(
        (resultado): resultado is RespuestaRpc & { ok: true } =>
          resultado.ok === true,
      );
      const conflictos = resultados.filter(
        (resultado) =>
          resultado.ok === false && resultado.codigo === "conflicto_horario",
      );
      expect(ganadoras).toHaveLength(2);
      expect(conflictos).toHaveLength(1);
      const profesionales = ganadoras
        .map((resultado) => resultado.cita?.profesional)
        .sort();
      expect(profesionales).toEqual(["Ana Activa", "Beto Activo"]);

      const filas = await filasMigracion<{ member_id: string }>(
        sqlMig()`
          select distinct member_id
          from public.appointments
          where business_id = ${ids.negocios.a}::uuid
            and inicio = ${inicio}::timestamptz
        `,
      );
      expect(filas.map((fila) => fila.member_id).sort()).toEqual(
        [ids.miembros.a1, ids.miembros.a2].sort(),
      );
    } finally {
      await Promise.allSettled(clientes.map((cliente) => cliente.end()));
    }
  });

  it("la misma clave de idempotencia devuelve la misma cita sin duplicarla", async () => {
    const inicio = instante(fechaLocal(6), "10:00");
    const idempotencia = idempotenciaUnica();
    const entrada = {
      ...entradaBase(),
      miembroId: ids.miembros.a1,
      inicio,
      idempotencia,
    };

    const primera = await llamarRpc(runtime(), entrada);
    expect(primera.ok).toBe(true);
    expect(primera.repetida).toBe(false);
    expect(primera.tokenConfirmacion).toMatch(/^[0-9a-f]{64}$/);

    const segunda = await llamarRpc(runtime(), {
      ...entrada,
      claveLimite: claveUnica(),
    });
    expect(segunda.ok).toBe(true);
    expect(segunda.repetida).toBe(true);
    expect(segunda.cita).toEqual(primera.cita);
    expect(segunda.tokenConfirmacion).toMatch(/^[0-9a-f]{64}$/);

    const [conteo] = await filasMigracion<{ total: number }>(
      sqlMig()`
        select count(*)::int as total
        from public.appointments
        where business_id = ${ids.negocios.a}::uuid
          and idempotency_key = ${idempotencia}
      `,
    );
    expect(conteo?.total).toBe(1);
  });
});

describe("cupo del plan Gratis por mes local", () => {
  it("rechaza la cita 31, no cuenta canceladas ni las del mes anterior y libera al cancelar", async () => {
    const db = sqlMig();
    await db`delete from public.rate_limits where business_id = ${ids.negocios.q}::uuid`;
    await db`delete from public.appointment_tokens where business_id = ${ids.negocios.q}::uuid`;
    await db`delete from public.reminders where business_id = ${ids.negocios.q}::uuid`;
    await db`delete from public.appointments where business_id = ${ids.negocios.q}::uuid`;

    let primeraCitaId = "";
    for (let indice = 0; indice < 30; indice += 1) {
      const inicio = instante(fechaLocal(3 + indice), "09:00");
      const fin = instante(fechaLocal(3 + indice), "09:30");
      const [fila] = await db<{ id: string }[]>`
        insert into public.appointments (
          business_id, customer_id, member_id, service_id,
          servicio_nombre, duracion_min, precio_centavos,
          inicio, fin, estado, origen
        )
        values (
          ${ids.negocios.q}::uuid, ${ids.clienteQ}::uuid, ${ids.miembros.q1}::uuid,
          ${ids.servicios.q}::uuid, ${datos.nombreServicioQ}, 30, 4000000,
          ${inicio}::timestamptz, ${fin}::timestamptz, 'confirmada', 'panel'
        )
        returning id
      `;
      if (indice === 0) {
        primeraCitaId = fila.id;
      }
    }
    for (let indice = 0; indice < 3; indice += 1) {
      const inicio = instante(fechaLocal(34 + indice), "09:00");
      const fin = instante(fechaLocal(34 + indice), "09:30");
      await db`
        insert into public.appointments (
          business_id, customer_id, member_id, service_id,
          servicio_nombre, duracion_min, precio_centavos,
          inicio, fin, estado, origen
        )
        values (
          ${ids.negocios.q}::uuid, ${ids.clienteQ}::uuid, ${ids.miembros.q1}::uuid,
          ${ids.servicios.q}::uuid, ${datos.nombreServicioQ}, 30, 4000000,
          ${inicio}::timestamptz, ${fin}::timestamptz, 'cancelada', 'panel'
        )
      `;
    }
    for (let indice = 0; indice < 2; indice += 1) {
      const inicio = instante(fechaLocal(-40 - indice), "09:00");
      const fin = instante(fechaLocal(-40 - indice), "09:30");
      await db`
        insert into public.appointments (
          business_id, customer_id, member_id, service_id,
          servicio_nombre, duracion_min, precio_centavos,
          inicio, fin, estado, origen, creado_en
        )
        values (
          ${ids.negocios.q}::uuid, ${ids.clienteQ}::uuid, ${ids.miembros.q1}::uuid,
          ${ids.servicios.q}::uuid, ${datos.nombreServicioQ}, 30, 4000000,
          ${inicio}::timestamptz, ${fin}::timestamptz, 'confirmada', 'panel',
          now() - interval '40 days'
        )
      `;
    }

    const claveLimite = claveUnica();
    const base = entradaBase({
      slug: datos.slugs.q,
      servicioId: ids.servicios.q,
      miembroId: ids.miembros.q1,
      inicio: instante(fechaLocal(45), "14:00"),
      claveLimite,
    });

    const rechazada = await llamarRpc(runtime(), base);
    expect(rechazada).toMatchObject({ ok: false, codigo: "cupo_plan" });

    await db`
      update public.appointments set estado = 'cancelada'
      where id = ${primeraCitaId}::uuid
    `;

    const permitida = await llamarRpc(runtime(), base);
    expect(permitida.ok).toBe(true);
    expect(permitida.cita?.estado).toBe("confirmada");

    const siguiente = await llamarRpc(runtime(), {
      ...base,
      inicio: instante(fechaLocal(45), "15:00"),
      idempotencia: idempotenciaUnica(),
    });
    expect(siguiente).toMatchObject({ ok: false, codigo: "cupo_plan" });

    const [conteo] = await filasMigracion<{ total: number }>(
      sqlMig()`
        select count(*)::int as total
        from public.appointments
        where business_id = ${ids.negocios.q}::uuid
          and estado <> 'cancelada'
          and creado_en >= (
            date_trunc('month', (now() at time zone 'America/Bogota'))
            at time zone 'America/Bogota'
          )
          and creado_en < (
            (
              date_trunc('month', (now() at time zone 'America/Bogota'))
              + interval '1 month'
            )
            at time zone 'America/Bogota'
          )
      `,
    );
    expect(conteo?.total).toBe(30);
  });
});

describe("confirmación por token y calendario", () => {
  it("lee la cita con token opaco sin PII, respeta slug/revocación y genera el .ics", async () => {
    const inicio = instante(fechaLocal(8), "16:00");
    const solicitud = {
      servicioId: ids.servicios.a,
      miembroId: null,
      inicio,
      cliente: {
        nombre: "Cliente Secreto Token",
        telefono: "+573009998877",
        correo: "secreto@ejemplo.test",
        autorizaDatos: true,
        autorizaWhatsapp: true,
      },
      idempotencia: idempotenciaUnica(),
    };
    const creada = await crearReservaPublica(
      datos.slugs.a,
      solicitud,
      claveUnica(),
    );
    expect(creada.ok).toBe(true);
    if (!creada.ok) {
      return;
    }
    const token = creada.tokenConfirmacion;

    const porSlug = await obtenerCitaPublicaPorToken(datos.slugs.a, token);
    expect(porSlug).not.toBeNull();
    if (!porSlug) {
      return;
    }
    expect(porSlug).toMatchObject({
      negocio: { nombre: datos.nombreNegocioA, slug: datos.slugs.a },
      servicio: {
        nombre: datos.nombreServicioA,
        duracionMin: 30,
        precioCentavos: datos.precioA,
      },
      estado: "confirmada",
    });
    expect(new Date(porSlug.inicio).toISOString()).toBe(inicio);
    const serializada = JSON.stringify(porSlug);
    expect(serializada).not.toContain("Cliente Secreto Token");
    expect(serializada).not.toContain("+573009998877");
    expect(serializada).not.toContain("secreto@ejemplo.test");
    expect(serializada).not.toContain("telefono");
    expect(serializada).not.toContain("correo");
    expect(serializada).not.toContain("customer");

    expect(await obtenerCitaPublicaPorToken(datos.slugs.b, token)).toBeNull();
    expect(
      await obtenerCitaPublicaPorToken(datos.slugs.a, "f".repeat(64)),
    ).toBeNull();
    expect(
      await obtenerCitaPublicaPorToken(datos.slugs.a, "no-es-token"),
    ).toBeNull();

    const respuesta = await obtenerCalendario(
      new Request(`http://localhost:3000/api/citas/${token}/calendario`),
      { params: Promise.resolve({ token }) },
    );
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get("Content-Type")).toBe(
      "text/calendar; charset=utf-8",
    );
    expect(respuesta.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="cita-.+\.ics"$/,
    );
    expect(respuesta.headers.get("Cache-Control")).toBe("no-store");
    const ics = await respuesta.text();
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("DTSTART:");
    expect(ics).toContain("DTEND:");
    expect(ics).toContain(datos.nombreServicioA);
    expect(ics).toContain(datos.nombreNegocioA);
    expect(ics).not.toContain(token);
    expect(ics).not.toContain("Cliente Secreto Token");
    expect(ics).not.toContain("+573009998877");
    expect(ics).not.toContain("secreto@ejemplo.test");

    const sinToken = await obtenerCalendario(
      new Request("http://localhost:3000/api/citas/invalido/calendario"),
      { params: Promise.resolve({ token: "invalido" }) },
    );
    expect(sinToken.status).toBe(404);

    await sqlMig()`
      update public.appointment_tokens
         set revocado_en = now()
       where business_id = ${ids.negocios.a}::uuid
    `;
    expect(await obtenerCitaPublicaPorToken(datos.slugs.a, token)).toBeNull();
    const revocado = await obtenerCalendario(
      new Request(`http://localhost:3000/api/citas/${token}/calendario`),
      { params: Promise.resolve({ token }) },
    );
    expect(revocado.status).toBe(404);
  });

  it("protege las funciones públicas con permisos mínimos y SECURITY DEFINER", async () => {
    const [privilegios] = await filasMigracion<{
      anon_crear: boolean;
      auth_crear: boolean;
      runtime_crear: boolean;
      anon_leer: boolean;
      auth_leer: boolean;
      runtime_leer: boolean;
      anon_privado: boolean;
      auth_privado: boolean;
      anon_limite: boolean;
    }>(
      sqlMig()`
        select
          has_function_privilege(
            'anon',
            'public.crear_reserva_publica(text,uuid,uuid,timestamptz,text,text,text,boolean,boolean,text,text)',
            'EXECUTE'
          ) as anon_crear,
          has_function_privilege(
            'authenticated',
            'public.crear_reserva_publica(text,uuid,uuid,timestamptz,text,text,text,boolean,boolean,text,text)',
            'EXECUTE'
          ) as auth_crear,
          has_function_privilege(
            'app_runtime',
            'public.crear_reserva_publica(text,uuid,uuid,timestamptz,text,text,text,boolean,boolean,text,text)',
            'EXECUTE'
          ) as runtime_crear,
          has_function_privilege(
            'anon',
            'public.cita_publica_por_token(text,text)',
            'EXECUTE'
          ) as anon_leer,
          has_function_privilege(
            'authenticated',
            'public.cita_publica_por_token(text,text)',
            'EXECUTE'
          ) as auth_leer,
          has_function_privilege(
            'app_runtime',
            'public.cita_publica_por_token(text,text)',
            'EXECUTE'
          ) as runtime_leer,
          has_function_privilege(
            'anon',
            'private.emitir_token_confirmacion(uuid,uuid,timestamptz)',
            'EXECUTE'
          ) as anon_privado,
          has_function_privilege(
            'authenticated',
            'private.emitir_token_confirmacion(uuid,uuid,timestamptz)',
            'EXECUTE'
          ) as auth_privado,
          has_function_privilege(
            'anon',
            'private.consumir_limite_intentos(uuid,text,integer,integer,timestamptz)',
            'EXECUTE'
          ) as anon_limite
      `,
    );
    expect(privilegios).toEqual({
      anon_crear: true,
      auth_crear: false,
      runtime_crear: false,
      anon_leer: true,
      auth_leer: false,
      runtime_leer: false,
      anon_privado: false,
      auth_privado: false,
      anon_limite: false,
    });

    const funciones = await filasMigracion<{
      proname: string;
      prosecdef: boolean;
      proconfig: string[] | null;
    }>(
      sqlMig()`
        select p.proname, p.prosecdef, p.proconfig
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname in ('crear_reserva_publica', 'cita_publica_por_token')
      `,
    );
    expect(funciones).toHaveLength(2);
    for (const funcion of funciones) {
      expect(funcion.prosecdef, funcion.proname).toBe(true);
      expect(funcion.proconfig ?? [], funcion.proname).toEqual(
        expect.arrayContaining([expect.stringMatching(/^search_path=/)]),
      );
    }
  });
});
