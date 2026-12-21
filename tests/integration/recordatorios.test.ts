import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as ejecutarCron } from "@/app/api/cron/recordatorios/route";
import { procesarRecordatoriosPendientes } from "@/features/recordatorios/procesar";
import { crearReservaPublica } from "@/features/reservas/reserva";
import { appointments } from "@/lib/db/schema";
import { conAnonimo, conUsuario } from "@/lib/db/tenant";
import type { AdaptadorCorreo, CorreoSalida } from "@/lib/email";
import {
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  OFFSET_BOGOTA_MINUTOS,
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
    a: randomUUID(),
    b: randomUUID(),
  },
  servicios: {
    a: randomUUID(),
    b: randomUUID(),
  },
};

const datos = {
  slugA: `recordatorios-a-${runId}`,
  slugB: `recordatorios-b-${runId}`,
  nombreNegocioA: `Estudio Recordatorios A ${runId}`,
  nombreNegocioB: `Estudio Recordatorios B ${runId}`,
  nombreServicioA: "Corte Recordatorio A",
  nombreServicioB: "Corte Recordatorio B",
};

let sqlMigracion: Sql | undefined;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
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

function redondearArriba15Minutos(ms: number): number {
  const paso = 15 * 60_000;
  return Math.ceil(ms / paso) * paso;
}

/**
 * Devuelve un instante futuro dentro de `[minHoras, maxHoras)` que cae en un
 * horario de 00:00 a 23:59 de Bogotá y deja terminar un servicio de 30 min el
 * mismo día local (inicio <= 23:15). El horario de los fixtures cubre todos
 * los días, así que siempre hay una ranura válida.
 */
function inicioEnRango(minHoras: number, maxHoras: number): string {
  const ahora = Date.now();
  const minMs = minHoras * 3_600_000;
  const maxMs = maxHoras * 3_600_000;
  let candidato = redondearArriba15Minutos(ahora + minMs);
  for (let intento = 0; intento < 200; intento += 1) {
    const restante = candidato - ahora;
    const local = new Date(candidato + OFFSET_BOGOTA_MINUTOS * 60_000);
    const minutosDia = local.getUTCHours() * 60 + local.getUTCMinutes();
    if (
      restante >= minMs &&
      restante < maxMs &&
      minutosDia >= 0 &&
      minutosDia <= 23 * 60 + 15
    ) {
      return new Date(candidato).toISOString();
    }
    candidato += 15 * 60_000;
  }
  throw new Error("No se encontró una hora de prueba válida.");
}

interface FilaRecordatorio extends Record<string, unknown> {
  id: string;
  appointment_id: string;
  canal: string;
  tipo: string;
  estado: string;
  intentos: number;
  programado_para: Date;
  proximo_intento: Date | null;
  enviado_en: Date | null;
  ultimo_error: string | null;
}

interface FilaCita extends Record<string, unknown> {
  id: string;
  inicio: Date;
  creado_en: Date;
}

async function obtenerCitaPorTelefono(
  telefono: string,
  negocioId: string = ids.negocios.a,
): Promise<FilaCita> {
  const filas = await filasMigracion<FilaCita>(
    sqlMig()`
      select a.id, a.inicio, a.creado_en
        from public.appointments as a
        join public.customers as c
          on c.id = a.customer_id
         and c.business_id = a.business_id
       where a.business_id = ${negocioId}::uuid
         and c.telefono = ${telefono}
       order by a.creado_en desc
       limit 1
    `,
  );
  if (!filas[0]) {
    throw new Error("No se encontró la cita de prueba.");
  }
  return filas[0];
}

async function obtenerRecordatorios(
  appointmentId: string,
): Promise<FilaRecordatorio[]> {
  return filasMigracion<FilaRecordatorio>(
    sqlMig()`
      select id, appointment_id, canal, tipo, estado, intentos,
             programado_para, proximo_intento, enviado_en, ultimo_error
        from public.reminders
       where appointment_id = ${appointmentId}::uuid
       order by case tipo
         when 'confirmacion' then 1
         when '24h' then 2
         else 3
       end
    `,
  );
}

interface SolicitudReserva {
  servicioId: string;
  miembroId: null;
  inicio: string;
  cliente: {
    nombre: string;
    telefono: string;
    correo: string;
    autorizaDatos: boolean;
    autorizaWhatsapp: boolean;
  };
  idempotencia: string;
}

function solicitudReserva(
  inicio: string,
  correo: string | null,
  telefono = telefonoColombiano(),
): SolicitudReserva {
  const solicitud: SolicitudReserva = {
    servicioId: ids.servicios.a,
    miembroId: null,
    inicio,
    cliente: {
      nombre: "Cliente Recordatorios",
      telefono,
      correo: correo ?? "",
      autorizaDatos: true,
      autorizaWhatsapp: false,
    },
    idempotencia: `idem-${randomUUID()}`,
  };
  return solicitud;
}

async function reservar(
  inicio: string,
  correo: string | null,
  telefono = telefonoColombiano(),
): Promise<{
  solicitud: SolicitudReserva;
  claveLimite: string;
  cita: FilaCita;
}> {
  const solicitud = solicitudReserva(inicio, correo, telefono);
  const claveLimite = hashToken();
  const resultado = await crearReservaPublica(
    datos.slugA,
    solicitud,
    claveLimite,
  );
  if (!resultado.ok) {
    throw new Error(`La reserva falló: ${resultado.codigo}`);
  }
  const cita = await obtenerCitaPorTelefono(telefono);
  return { solicitud, claveLimite, cita };
}

async function limpiarNegocios(): Promise<void> {
  const db = sqlMig();
  const negocios = [ids.negocios.a, ids.negocios.b];
  await db`delete from public.rate_limits where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.appointment_tokens where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.reminders where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.appointments where business_id = any(${negocios}::uuid[])`;
  await db`delete from public.customers where business_id = any(${negocios}::uuid[])`;
}

beforeAll(async () => {
  sqlMigracion = conectarMigracion();
  const db = sqlMig();

  await crearUsuarioAuth(
    db,
    ids.usuarios.ownerA,
    `recordatorios-owner-a-${runId}@ejemplo.test`,
  );
  await crearUsuarioAuth(
    db,
    ids.usuarios.ownerB,
    `recordatorios-owner-b-${runId}@ejemplo.test`,
  );

  await db`
    insert into public.businesses (
      id, nombre, slug, slot_interval_min, min_advance_min, max_advance_days
    )
    values
      (${ids.negocios.a}::uuid, ${datos.nombreNegocioA}, ${datos.slugA}, 15, 0, 60),
      (${ids.negocios.b}::uuid, ${datos.nombreNegocioB}, ${datos.slugB}, 15, 0, 60)
  `;

  await db`
    insert into public.subscriptions (business_id, plan, estado)
    values
      (${ids.negocios.a}::uuid, 'gratis', 'prueba'),
      (${ids.negocios.b}::uuid, 'pro', 'activa')
  `;

  await db`
    insert into public.members (
      id, business_id, user_id, rol, nombre, activo, es_atendible,
      estado_invitacion
    )
    values
      (${ids.miembros.a}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.ownerA}::uuid, 'owner', 'Ana Recordatorios', true, true, 'aceptada'),
      (${ids.miembros.b}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.ownerB}::uuid, 'owner', 'Beto Recordatorios', true, true, 'aceptada')
  `;

  await db`
    insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
    values
      (${ids.servicios.a}::uuid, ${ids.negocios.a}::uuid, ${datos.nombreServicioA}, 30, 5000000, true),
      (${ids.servicios.b}::uuid, ${ids.negocios.b}::uuid, ${datos.nombreServicioB}, 30, 6000000, true)
  `;

  await db`
    insert into public.member_services (business_id, member_id, service_id)
    values
      (${ids.negocios.a}::uuid, ${ids.miembros.a}::uuid, ${ids.servicios.a}::uuid),
      (${ids.negocios.b}::uuid, ${ids.miembros.b}::uuid, ${ids.servicios.b}::uuid)
  `;

  await db`
    insert into public.working_hours (
      business_id, member_id, dia_semana, hora_inicio, hora_fin
    )
    select ${ids.negocios.a}::uuid, ${ids.miembros.a}::uuid, dia, '00:00'::time, '23:59'::time
      from generate_series(0, 6) as dia
    union all
    select ${ids.negocios.b}::uuid, ${ids.miembros.b}::uuid, dia, '00:00'::time, '23:59'::time
      from generate_series(0, 6) as dia
  `;
});

beforeEach(async () => {
  await limpiarNegocios();
});

afterAll(async () => {
  if (!sqlMigracion) {
    return;
  }
  try {
    await limpiarNegocios();
    await sqlMigracion`delete from public.working_hours where business_id = any(${[ids.negocios.a, ids.negocios.b]}::uuid[])`;
    await sqlMigracion`delete from public.member_services where business_id = any(${[ids.negocios.a, ids.negocios.b]}::uuid[])`;
    await sqlMigracion`delete from public.services where business_id = any(${[ids.negocios.a, ids.negocios.b]}::uuid[])`;
    await sqlMigracion`delete from public.subscriptions where business_id = any(${[ids.negocios.a, ids.negocios.b]}::uuid[])`;
    await sqlMigracion`delete from public.members where business_id = any(${[ids.negocios.a, ids.negocios.b]}::uuid[])`;
    await sqlMigracion`delete from public.businesses where id = any(${[ids.negocios.a, ids.negocios.b]}::uuid[])`;
    await sqlMigracion`delete from auth.users where id = any(${[ids.usuarios.ownerA, ids.usuarios.ownerB]}::uuid[])`;
  } finally {
    await sqlMigracion.end();
    sqlMigracion = undefined;
  }
});

function adaptadorFalso(
  manejador: (
    mensaje: CorreoSalida,
  ) => Promise<
    | { ok: true; modoPrueba: boolean; id: string | null }
    | { ok: false; codigo: string; reintentable: boolean }
  >,
): { adaptador: AdaptadorCorreo; mensajes: CorreoSalida[] } {
  const mensajes: CorreoSalida[] = [];
  return {
    mensajes,
    adaptador: {
      async enviar(mensaje) {
        mensajes.push(mensaje);
        return manejador(mensaje);
      },
    },
  };
}

describe("programación de recordatorios en crear_reserva_publica", () => {
  it("programa confirmación, 24 h y 2 h con correo y no duplica al repetir idempotencia", async () => {
    const inicio = instante(fechaLocal(4), "10:00");
    const telefono = telefonoColombiano();
    const solicitud = solicitudReserva(
      inicio,
      "  Cliente@Ejemplo.TEST ",
      telefono,
    );
    const claveLimite = hashToken();

    const primera = await crearReservaPublica(
      datos.slugA,
      solicitud,
      claveLimite,
    );
    expect(primera.ok).toBe(true);
    if (!primera.ok) {
      return;
    }
    expect(primera.repetida).toBe(false);

    const cita = await obtenerCitaPorTelefono(telefono);
    const recordatorios = await obtenerRecordatorios(cita.id);
    expect(recordatorios).toHaveLength(3);
    expect(recordatorios.map((r) => [r.tipo, r.canal, r.estado])).toEqual([
      ["confirmacion", "correo", "programado"],
      ["24h", "correo", "programado"],
      ["2h", "correo", "programado"],
    ]);
    expect(recordatorios.every((r) => r.intentos === 0)).toBe(true);
    expect(recordatorios.every((r) => r.proximo_intento === null)).toBe(true);
    expect(new Date(recordatorios[0].programado_para).getTime()).toBe(
      new Date(cita.creado_en).getTime(),
    );
    expect(new Date(recordatorios[1].programado_para).getTime()).toBe(
      new Date(cita.inicio).getTime() - 24 * 3_600_000,
    );
    expect(new Date(recordatorios[2].programado_para).getTime()).toBe(
      new Date(cita.inicio).getTime() - 2 * 3_600_000,
    );

    const repetida = await crearReservaPublica(
      datos.slugA,
      solicitud,
      claveLimite,
    );
    expect(repetida.ok).toBe(true);
    if (repetida.ok) {
      expect(repetida.repetida).toBe(true);
    }
    expect(await obtenerRecordatorios(cita.id)).toHaveLength(3);

    const filasVisibles = await conUsuario(ids.usuarios.ownerA, async (db) =>
      db.execute(
        sql`select id from public.reminders where appointment_id = ${cita.id}::uuid`,
      ),
    );
    expect(Array.from(filasVisibles)).toHaveLength(3);
  });

  it("en plan Gratis sin correo no crea recordatorios ni envíos", async () => {
    const inicio = instante(fechaLocal(4), "10:00");
    const { cita } = await reservar(inicio, null);
    expect(await obtenerRecordatorios(cita.id)).toHaveLength(0);

    const { adaptador, mensajes } = adaptadorFalso(async () => ({
      ok: true,
      modoPrueba: true,
      id: null,
    }));
    const resumen = await procesarRecordatoriosPendientes({
      ahora: new Date(inicio),
      adaptador,
    });
    expect(mensajes).toHaveLength(0);
    expect(resumen.reclamados).toBe(0);
    expect(resumen.enviados).toBe(0);
  });

  it("programa solo 2 h si faltan entre 2 h y 24 h, y solo confirmación si faltan menos de 2 h", async () => {
    const telefonoMedio = telefonoColombiano();
    const { cita: citaMedio } = await reservar(
      inicioEnRango(2.25, 23.5),
      "medio@ejemplo.test",
      telefonoMedio,
    );
    const recordatoriosMedio = await obtenerRecordatorios(citaMedio.id);
    expect(recordatoriosMedio.map((r) => r.tipo)).toEqual([
      "confirmacion",
      "2h",
    ]);
    expect(new Date(recordatoriosMedio[1].programado_para).getTime()).toBe(
      new Date(citaMedio.inicio).getTime() - 2 * 3_600_000,
    );

    const telefonoCercano = telefonoColombiano();
    const { cita: citaCercana } = await reservar(
      inicioEnRango(0.1, 1.8),
      "cercano@ejemplo.test",
      telefonoCercano,
    );
    const recordatoriosCercanos = await obtenerRecordatorios(citaCercana.id);
    expect(recordatoriosCercanos.map((r) => r.tipo)).toEqual(["confirmacion"]);
  });

  it("cancelar la cita anula recordatorios pendientes y no genera envíos", async () => {
    const inicio = instante(fechaLocal(4), "10:00");
    const { cita } = await reservar(inicio, "cancelada@ejemplo.test");
    expect(await obtenerRecordatorios(cita.id)).toHaveLength(3);

    await conUsuario(ids.usuarios.ownerA, async (db) => {
      await db
        .update(appointments)
        .set({ estado: "cancelada" })
        .where(
          and(
            eq(appointments.id, cita.id),
            eq(appointments.businessId, ids.negocios.a),
          ),
        );
    });

    const cancelados = await obtenerRecordatorios(cita.id);
    expect(cancelados).toHaveLength(3);
    expect(cancelados.every((r) => r.estado === "cancelado")).toBe(true);
    expect(cancelados.every((r) => r.proximo_intento === null)).toBe(true);

    const { adaptador, mensajes } = adaptadorFalso(async () => ({
      ok: true,
      modoPrueba: true,
      id: null,
    }));
    const resumen = await procesarRecordatoriosPendientes({
      ahora: new Date(cita.inicio),
      adaptador,
    });
    expect(resumen.reclamados).toBe(0);
    expect(mensajes).toHaveLength(0);
    const trasProcesar = await obtenerRecordatorios(cita.id);
    expect(trasProcesar.every((r) => r.estado === "cancelado")).toBe(true);
    expect(trasProcesar.every((r) => r.enviado_en === null)).toBe(true);
  });
});

describe("procesamiento de la cola de recordatorios", () => {
  it("envía los recordatorios una sola vez y registra enviado_en", async () => {
    const inicio = instante(fechaLocal(4), "10:00");
    const { cita } = await reservar(inicio, "envio@ejemplo.test");
    const recordatorios = await obtenerRecordatorios(cita.id);
    const { adaptador, mensajes } = adaptadorFalso(async () => ({
      ok: true,
      modoPrueba: true,
      id: null,
    }));
    const ahora = new Date(cita.inicio);

    const primero = await procesarRecordatoriosPendientes({
      ahora,
      adaptador,
    });
    expect(primero).toMatchObject({
      reclamados: 3,
      enviados: 3,
      reintentos: 0,
      fallidos: 0,
      omitidos: 0,
      errores: 0,
    });
    expect(mensajes).toHaveLength(3);
    expect(mensajes.every((m) => m.para === "envio@ejemplo.test")).toBe(true);
    const asuntos = mensajes.map((m) => m.asunto);
    expect(asuntos).toHaveLength(3);
    expect(asuntos).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Confirmación"),
        expect.stringContaining("24 horas"),
        expect.stringContaining("2 horas"),
      ]),
    );
    const enviados = await obtenerRecordatorios(cita.id);
    expect(enviados.every((r) => r.estado === "enviado")).toBe(true);
    expect(enviados.every((r) => r.intentos === 1)).toBe(true);
    expect(enviados.every((r) => r.ultimo_error === null)).toBe(true);
    expect(
      enviados.every(
        (r) =>
          r.enviado_en !== null &&
          new Date(r.enviado_en).getTime() === ahora.getTime(),
      ),
    ).toBe(true);
    expect(enviados.map((r) => r.id).sort()).toEqual(
      recordatorios.map((r) => r.id).sort(),
    );

    const segundo = await procesarRecordatoriosPendientes({
      ahora,
      adaptador,
    });
    expect(segundo.reclamados).toBe(0);
    expect(segundo.enviados).toBe(0);
    expect(mensajes).toHaveLength(3);
  });

  it("un fallo reintenta con backoff, no bloquea el resto y termina en fallido", async () => {
    const telefonoFalla = telefonoColombiano();
    const telefonoOk = telefonoColombiano();
    const { cita: citaFalla } = await reservar(
      instante(fechaLocal(4), "10:00"),
      "falla@ejemplo.test",
      telefonoFalla,
    );
    const { cita: citaOk } = await reservar(
      instante(fechaLocal(4), "11:00"),
      "ok@ejemplo.test",
      telefonoOk,
    );
    expect(await obtenerRecordatorios(citaFalla.id)).toHaveLength(3);
    expect(await obtenerRecordatorios(citaOk.id)).toHaveLength(3);

    const { adaptador, mensajes } = adaptadorFalso(async (mensaje) => {
      if (mensaje.para === "falla@ejemplo.test") {
        return {
          ok: false,
          codigo: "error_http_503",
          reintentable: true,
        };
      }
      return { ok: true, modoPrueba: true, id: null };
    });

    const ahora1 = new Date(citaFalla.creado_en);
    // La confirmación de la cita OK se creó después; se usa un instante
    // posterior a ambas reservas para que las dos confirmaciones estén vencidas.
    const ahora = new Date(Math.max(ahora1.getTime(), Date.now()));
    const r1 = await procesarRecordatoriosPendientes({
      ahora,
      adaptador,
      limite: 10,
    });
    expect(r1.reclamados).toBe(2);
    expect(r1.enviados).toBe(1);
    expect(r1.reintentos).toBe(1);
    expect(r1.fallidos).toBe(0);
    expect(r1.errores).toBe(0);
    expect(mensajes).toHaveLength(2);

    const filaOk = (await obtenerRecordatorios(citaOk.id)).find(
      (r) => r.tipo === "confirmacion",
    );
    expect(filaOk?.estado).toBe("enviado");

    let filaFalla = (await obtenerRecordatorios(citaFalla.id)).find(
      (r) => r.tipo === "confirmacion",
    );
    expect(filaFalla).toMatchObject({
      estado: "programado",
      intentos: 1,
      ultimo_error: "error_http_503",
    });
    expect(new Date(filaFalla!.proximo_intento!).getTime()).toBe(
      ahora.getTime() + 5 * 60_000,
    );

    const antesDeTiempo = new Date(ahora.getTime() + 60_000);
    const sinReintento = await procesarRecordatoriosPendientes({
      ahora: antesDeTiempo,
      adaptador,
    });
    expect(sinReintento.reclamados).toBe(0);
    expect(mensajes).toHaveLength(2);

    const ahora2 = new Date(ahora.getTime() + 5 * 60_000);
    const r2 = await procesarRecordatoriosPendientes({
      ahora: ahora2,
      adaptador,
    });
    expect(r2).toMatchObject({ reclamados: 1, reintentos: 1, fallidos: 0 });
    filaFalla = (await obtenerRecordatorios(citaFalla.id)).find(
      (r) => r.tipo === "confirmacion",
    );
    expect(filaFalla).toMatchObject({ estado: "programado", intentos: 2 });
    expect(new Date(filaFalla!.proximo_intento!).getTime()).toBe(
      ahora2.getTime() + 15 * 60_000,
    );

    const ahora3 = new Date(ahora2.getTime() + 15 * 60_000);
    const r3 = await procesarRecordatoriosPendientes({
      ahora: ahora3,
      adaptador,
    });
    expect(r3).toMatchObject({ reclamados: 1, reintentos: 1 });
    const ahora4 = new Date(ahora3.getTime() + 60 * 60_000);
    const r4 = await procesarRecordatoriosPendientes({
      ahora: ahora4,
      adaptador,
    });
    expect(r4).toMatchObject({ reclamados: 1, reintentos: 0, fallidos: 1 });
    filaFalla = (await obtenerRecordatorios(citaFalla.id)).find(
      (r) => r.tipo === "confirmacion",
    );
    expect(filaFalla).toMatchObject({
      estado: "fallido",
      intentos: 4,
      proximo_intento: null,
      ultimo_error: "error_http_503",
    });

    const r5 = await procesarRecordatoriosPendientes({
      ahora: new Date(ahora4.getTime() + 60 * 60_000),
      adaptador,
    });
    expect(r5.reclamados).toBe(0);
  });

  it("un fallo no reintentable pasa directo a fallido", async () => {
    const inicio = instante(fechaLocal(4), "10:00");
    const { cita } = await reservar(inicio, "invalido@ejemplo.test");
    const { adaptador } = adaptadorFalso(async () => ({
      ok: false,
      codigo: "error_http_400",
      reintentable: false,
    }));
    const ahora = new Date(new Date(cita.creado_en).getTime() + 1_000);
    const resumen = await procesarRecordatoriosPendientes({
      ahora,
      adaptador,
    });
    expect(resumen).toMatchObject({
      reclamados: 1,
      reintentos: 0,
      fallidos: 1,
    });
    const confirmacion = (await obtenerRecordatorios(cita.id)).find(
      (r) => r.tipo === "confirmacion",
    );
    expect(confirmacion).toMatchObject({
      estado: "fallido",
      intentos: 1,
      proximo_intento: null,
      ultimo_error: "error_http_400",
    });
  });

  it("dos reclamaciones simultáneas no duplican filas gracias a SKIP LOCKED", async () => {
    const telefonos = [
      telefonoColombiano(),
      telefonoColombiano(),
      telefonoColombiano(),
    ];
    for (const [indice, telefono] of telefonos.entries()) {
      const hora = `${String(10 + indice).padStart(2, "0")}:00`;
      await reservar(
        instante(fechaLocal(4), hora),
        "cola@ejemplo.test",
        telefono,
      );
    }

    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error("Falta DATABASE_URL para la prueba de concurrencia.");
    }
    const cliente1 = postgres(url, { max: 1, prepare: false, ssl: "require" });
    const cliente2 = postgres(url, { max: 1, prepare: false, ssl: "require" });

    let liberarPrimero: (() => void) | undefined;
    let marcarListo: (() => void) | undefined;
    const listo = new Promise<void>((resolver) => {
      marcarListo = resolver;
    });
    const espera = new Promise<void>((resolver) => {
      liberarPrimero = resolver;
    });

    try {
      const ahora = new Date();
      const primero = cliente1.begin(async (tx) => {
        await tx.unsafe("set local role recordatorios_worker");
        const filas = await tx<{ id: string }[]>`
          select id from public.reclamar_recordatorios(${ahora}::timestamptz, 10)
        `;
        marcarListo?.();
        await espera;
        return filas;
      });

      await listo;
      const segundo = await cliente2.begin(async (tx) => {
        await tx.unsafe("set local role recordatorios_worker");
        return tx<{ id: string }[]>`
          select id from public.reclamar_recordatorios(${ahora}::timestamptz, 10)
        `;
      });
      expect(segundo).toHaveLength(0);

      liberarPrimero?.();
      const filasPrimero = await primero;
      const idsReclamados = filasPrimero.map((fila) => fila.id);
      expect(idsReclamados).toHaveLength(3);
      expect(new Set(idsReclamados).size).toBe(3);

      const procesando = await filasMigracion<{ id: string; estado: string }>(
        sqlMig()`select id, estado from public.reminders where id = any(${idsReclamados}::uuid[])`,
      );
      expect(procesando).toHaveLength(3);
      expect(procesando.every((fila) => fila.estado === "procesando")).toBe(
        true,
      );
    } finally {
      liberarPrimero?.();
      await cliente1.end();
      await cliente2.end();
    }
  });

  it("dos ejecuciones simultáneas del procesamiento no duplican envíos", async () => {
    const inicio = instante(fechaLocal(4), "10:00");
    const { cita } = await reservar(
      inicio,
      "simultaneo@ejemplo.test",
      telefonoColombiano(),
    );
    const { adaptador, mensajes } = adaptadorFalso(async () => {
      await new Promise((resolver) => setTimeout(resolver, 30));
      return { ok: true, modoPrueba: true, id: null };
    });

    const ahora = new Date(cita.inicio);
    const [primera, segunda] = await Promise.all([
      procesarRecordatoriosPendientes({ ahora, adaptador }),
      procesarRecordatoriosPendientes({ ahora, adaptador }),
    ]);

    expect(primera.reclamados + segunda.reclamados).toBe(3);
    expect(primera.enviados + segunda.enviados).toBe(3);
    expect(mensajes).toHaveLength(3);
    expect(new Set(mensajes.map((mensaje) => mensaje.asunto)).size).toBe(3);
    const filas = await obtenerRecordatorios(cita.id);
    expect(filas.every((fila) => fila.estado === "enviado")).toBe(true);
    expect(filas.every((fila) => fila.intentos === 1)).toBe(true);
  });
});

describe("ruta del cron, permisos y job de pg_cron", () => {
  it("responde 401 sin secreto y procesa en modo prueba con Bearer correcto", async () => {
    const entornoPrevio = {
      CRON_SECRET: process.env.CRON_SECRET,
      CORREOS_MODO_PRUEBA: process.env.CORREOS_MODO_PRUEBA,
    };
    process.env.CRON_SECRET = "secreto-integracion-turnoya";
    process.env.CORREOS_MODO_PRUEBA = "true";

    try {
      const inicio = instante(fechaLocal(4), "10:00");
      const telefono = telefonoColombiano();
      const { cita } = await reservar(inicio, "ruta@ejemplo.test", telefono);

      const sinSecreto = await ejecutarCron(
        new NextRequest("http://localhost/api/cron/recordatorios", {
          method: "POST",
        }),
      );
      expect(sinSecreto.status).toBe(401);
      expect((await obtenerRecordatorios(cita.id))[0].estado).toBe(
        "programado",
      );

      const incorrecto = await ejecutarCron(
        new NextRequest("http://localhost/api/cron/recordatorios", {
          method: "POST",
          headers: { authorization: "Bearer otro-secreto" },
        }),
      );
      expect(incorrecto.status).toBe(401);

      const correcto = await ejecutarCron(
        new NextRequest("http://localhost/api/cron/recordatorios", {
          method: "POST",
          headers: {
            authorization: "Bearer secreto-integracion-turnoya",
          },
        }),
      );
      expect(correcto.status).toBe(200);
      const cuerpo = (await correcto.json()) as Record<string, unknown>;
      expect(cuerpo).toMatchObject({
        ok: true,
        reclamados: 1,
        enviados: 1,
        reintentos: 0,
        fallidos: 0,
        omitidos: 0,
        errores: 0,
      });
      const textoRespuesta = JSON.stringify(cuerpo);
      expect(textoRespuesta).not.toContain("ruta@ejemplo.test");
      expect(textoRespuesta).not.toContain(telefono);
      expect(textoRespuesta).not.toContain("Cliente Recordatorios");

      const confirmacion = (await obtenerRecordatorios(cita.id)).find(
        (r) => r.tipo === "confirmacion",
      );
      expect(confirmacion?.estado).toBe("enviado");
      expect(confirmacion?.intentos).toBe(1);
      expect(confirmacion?.enviado_en).not.toBeNull();

      const repetida = await ejecutarCron(
        new NextRequest("http://localhost/api/cron/recordatorios", {
          method: "POST",
          headers: {
            authorization: "Bearer secreto-integracion-turnoya",
          },
        }),
      );
      expect(repetida.status).toBe(200);
      expect(await repetida.json()).toMatchObject({
        ok: true,
        reclamados: 0,
        enviados: 0,
      });
    } finally {
      for (const [clave, valor] of Object.entries(entornoPrevio)) {
        if (valor === undefined) {
          delete process.env[clave];
        } else {
          process.env[clave] = valor;
        }
      }
    }
  });

  it("el job aparece en Supabase y los roles no autorizados no ejecutan la cola", async () => {
    const jobs = await filasMigracion<{
      jobname: string;
      schedule: string;
      command: string;
      active: boolean;
    }>(
      sqlMig()`
        select jobname, schedule, command, active
          from cron.job
         where jobname = 'turnoya-recordatorios'
      `,
    );
    expect(jobs).toEqual([
      {
        jobname: "turnoya-recordatorios",
        schedule: "*/5 * * * *",
        command: "SELECT private.disparar_recordatorios();",
        active: true,
      },
    ]);

    const privilegios = await filasMigracion<{
      worker: boolean;
      anon: boolean;
      authenticated: boolean;
      app_runtime: boolean;
    }>(
      sqlMig()`
        select
          has_function_privilege(
            'recordatorios_worker',
            'public.reclamar_recordatorios(timestamptz,integer)',
            'EXECUTE'
          ) as worker,
          has_function_privilege(
            'anon',
            'public.reclamar_recordatorios(timestamptz,integer)',
            'EXECUTE'
          ) as anon,
          has_function_privilege(
            'authenticated',
            'public.reclamar_recordatorios(timestamptz,integer)',
            'EXECUTE'
          ) as authenticated,
          has_function_privilege(
            'app_runtime',
            'public.reclamar_recordatorios(timestamptz,integer)',
            'EXECUTE'
          ) as app_runtime
      `,
    );
    expect(privilegios[0]).toEqual({
      worker: true,
      anon: false,
      authenticated: false,
      app_runtime: false,
    });

    const sinTablas = await filasMigracion<{
      reminders: boolean;
      appointments: boolean;
    }>(
      sqlMig()`
        select
          has_table_privilege(
            'recordatorios_worker', 'public.reminders', 'SELECT'
          ) as reminders,
          has_table_privilege(
            'recordatorios_worker', 'public.appointments', 'SELECT'
          ) as appointments
      `,
    );
    expect(sinTablas[0]).toEqual({ reminders: false, appointments: false });

    await esperarCodigoError(
      conAnonimo(async (db) => {
        await db.execute(
          sql`select * from public.reclamar_recordatorios(now(), 1)`,
        );
      }),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, async (db) => {
        await db.execute(
          sql`select * from public.reclamar_recordatorios(now(), 1)`,
        );
      }),
      "42501",
    );
  });
});
