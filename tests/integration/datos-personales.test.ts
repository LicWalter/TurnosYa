import { randomUUID } from "node:crypto";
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
import { VERSION_POLITICA } from "@/config/legal";
import {
  anonimizarClienteEnBd,
  listarClientesEnBd,
} from "@/features/clientes/repositorio";
import { solicitarEliminacionNegocio } from "@/features/negocio/eliminacion";
import {
  obtenerDisponibilidadPublica,
  obtenerNegocioPublico,
} from "@/features/reservas/publico";
import { crearReservaPublica } from "@/features/reservas/reserva";
import { conAnonimo, conUsuario } from "@/lib/db/tenant";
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

const sesionActual = vi.hoisted(() => ({ valor: null as unknown }));
vi.mock("@/features/negocio/queries", () => ({
  requerirContextoNegocio: async () => sesionActual.valor,
  obtenerContextoNegocio: async () => null,
}));

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
function crearFixture(letra: string) {
  return {
    dueno: randomUUID(),
    negocio: randomUUID(),
    miembro: randomUUID(),
    servicio: randomUUID(),
    slug: `datos-${letra}-${runId}`,
  };
}
const A = crearFixture("a");
const B = crearFixture("b");
const staff = randomUUID();
const negocios = [A.negocio, B.negocio];
let conexion: Sql | undefined;

function db(): Sql {
  if (!conexion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return conexion;
}

const fechaCita = sumarDiasFechaLocal(fechaLocalBogota(new Date()), 5) ?? "";

async function reservar(
  hora: string,
  telefono: string,
  opciones: { f?: typeof A; whatsapp?: boolean } = {},
) {
  const f = opciones.f ?? A;
  const inicio = fechaLocalHoraBogotaAUtc(fechaCita, hora);
  return crearReservaPublica(
    f.slug,
    {
      servicioId: f.servicio,
      miembroId: f.miembro,
      inicio: inicio?.toISOString() ?? "",
      cliente: {
        nombre: "Persona Real",
        telefono,
        correo: "persona@ejemplo.test",
        autorizaDatos: true,
        autorizaWhatsapp: opciones.whatsapp ?? false,
      },
      idempotencia: `idem-${randomUUID()}`,
    },
    hashToken(),
  );
}

async function clientePorTelefono(telefono: string): Promise<string> {
  const [fila] = await filasMigracion<{ id: string }>(
    db()`select id from public.customers where telefono = ${telefono} and business_id = any(${negocios}::uuid[])`,
  );
  return fila.id;
}

beforeAll(async () => {
  conexion = conectarMigracion();
  await crearUsuarioAuth(db(), staff, `staff-${A.slug}@ejemplo.test`);
  for (const f of [A, B]) {
    await crearUsuarioAuth(db(), f.dueno, `${f.slug}@ejemplo.test`);
    await db()`insert into public.businesses (id, nombre, slug) values (${f.negocio}::uuid, 'Estudio Datos', ${f.slug})`;
    await db()`insert into public.subscriptions (business_id, plan, estado) values (${f.negocio}::uuid, 'basico', 'activa')`;
    await db()`insert into public.members (id, business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion)
      values (${f.miembro}::uuid, ${f.negocio}::uuid, ${f.dueno}::uuid, 'owner', 'Ana', true, true, 'aceptada')`;
    await db()`insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
      values (${f.servicio}::uuid, ${f.negocio}::uuid, 'Corte', 30, 5000000, true)`;
    await db()`insert into public.member_services (business_id, member_id, service_id)
      values (${f.negocio}::uuid, ${f.miembro}::uuid, ${f.servicio}::uuid)`;
    await db()`insert into public.working_hours (business_id, member_id, dia_semana, hora_inicio, hora_fin)
      select ${f.negocio}::uuid, ${f.miembro}::uuid, dia, '08:00'::time, '18:00'::time from generate_series(0, 6) as dia`;
  }
  await db()`insert into public.members (business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion)
    values (${A.negocio}::uuid, ${staff}::uuid, 'staff', 'Beto', true, false, 'aceptada')`;
});

beforeEach(() => {
  sesionActual.valor = {
    usuario: { id: A.dueno },
    contexto: { negocioId: A.negocio, rol: "owner", slug: A.slug },
  };
});

afterAll(async () => {
  if (!conexion) {
    return;
  }
  try {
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
    await db()`delete from public.businesses where id = any(${negocios}::uuid[])`;
    await db()`delete from auth.users where id = any(${[A.dueno, B.dueno, staff]}::uuid[])`;
  } finally {
    await conexion.end();
    conexion = undefined;
  }
});

describe("registro de consentimiento", () => {
  it("guarda versión, origen y fecha una vez por cliente", async () => {
    const telefono = telefonoColombiano();
    expect(await reservar("08:00", telefono)).toMatchObject({ ok: true });
    expect(await reservar("09:00", telefono, { whatsapp: true })).toMatchObject(
      { ok: true },
    );
    const cliente = await clientePorTelefono(telefono);
    const filas = await conUsuario(A.dueno, (base) =>
      consultar<{ tipo: string; version: string; origen: string }>(
        base,
        sql`select tipo, version, origen from public.consents where customer_id = ${cliente}::uuid and creado_en <= now() order by tipo`,
      ),
    );
    expect(filas).toEqual([
      { tipo: "datos", version: VERSION_POLITICA, origen: "reserva" },
      { tipo: "whatsapp", version: VERSION_POLITICA, origen: "reserva" },
    ]);
  });

  it("aísla negocios y no permite falsificar ni borrar registros", async () => {
    const contar = (usuario: string) =>
      conUsuario(usuario, (base) =>
        consultar(base, sql`select id from public.consents`),
      );
    expect((await contar(A.dueno)).length).toBeGreaterThan(0);
    expect(await contar(B.dueno)).toHaveLength(0);
    expect(await contar(staff)).toHaveLength(0);
    const insertar = (usuario: string, titular: string) =>
      conUsuario(usuario, (base) =>
        base.execute(
          sql`insert into public.consents (business_id, user_id, tipo, version, origen) values (${A.negocio}::uuid, ${titular}::uuid, 'terminos', 'x', 'onboarding')`,
        ),
      );
    await esperarCodigoError(insertar(B.dueno, B.dueno), "42501");
    await esperarCodigoError(insertar(staff, staff), "42501");
    await esperarCodigoError(insertar(A.dueno, staff), "42501");
    await esperarCodigoError(
      conUsuario(A.dueno, (base) =>
        base.execute(sql`delete from public.consents`),
      ),
      "42501",
    );
    await esperarCodigoError(
      conAnonimo((base) => base.execute(sql`select 1 from public.consents`)),
      "42501",
    );
  });
});

describe("anonimizar un cliente", () => {
  it("solo el dueño puede, y no si hay citas por atender", async () => {
    const telefono = telefonoColombiano();
    expect(await reservar("10:00", telefono)).toMatchObject({ ok: true });
    const cliente = await clientePorTelefono(telefono);
    const intentar = (usuario: string) =>
      conUsuario(usuario, (base) => anonimizarClienteEnBd(base, cliente));
    expect(await intentar(B.dueno)).toBe("no_encontrado");
    expect(await intentar(staff)).toBe("no_encontrado");
    expect(await intentar(A.dueno)).toBe("citas_pendientes");
    await esperarCodigoError(
      conAnonimo((base) => anonimizarClienteEnBd(base, cliente)),
      "42501",
    );

    await db()`update public.appointments set estado = 'atendida', precio_final_centavos = 4000000 where customer_id = ${cliente}::uuid`;
    expect(await intentar(A.dueno)).toBe("ok");
    expect(await intentar(A.dueno)).toBe("ok");

    const [fila] = await filasMigracion(
      db()`select nombre, telefono, correo, notas, autoriza_datos from public.customers where id = ${cliente}::uuid`,
    );
    expect(fila).toEqual({
      nombre: "Cliente eliminado",
      telefono: null,
      correo: null,
      notas: null,
      autoriza_datos: false,
    });
    const [restos] = await filasMigracion(
      db()`select
        (select count(*)::int from public.appointments where customer_id = ${cliente}::uuid and precio_final_centavos = 4000000) as citas,
        (select count(*)::int from public.appointment_tokens t join public.appointments a on a.id = t.appointment_id where a.customer_id = ${cliente}::uuid) as tokens,
        (select count(*)::int from public.consents where customer_id = ${cliente}::uuid) as consentimientos`,
    );
    expect(restos).toEqual({ citas: 1, tokens: 0, consentimientos: 1 });
    const lista = await conUsuario(A.dueno, (base) =>
      listarClientesEnBd(base, { negocioId: A.negocio, rol: "owner" }, {
        patronNombre: null,
        patronTelefono: null,
      } as never),
    );
    expect(lista.map((c) => c.id)).not.toContain(cliente);

    // La misma persona puede volver a reservar: es un cliente nuevo.
    expect(await reservar("11:00", telefono)).toMatchObject({ ok: true });
    expect(await clientePorTelefono(telefono)).not.toBe(cliente);
  });
});

describe("eliminar el negocio", () => {
  it("cierra la página, cancela citas y purga solo al vencer el plazo", async () => {
    expect(
      await solicitarEliminacionNegocio({ confirmacion: "otra-cosa" }),
    ).toMatchObject({ ok: false });
    expect(await obtenerNegocioPublico(A.slug)).not.toBeNull();
    expect(await solicitarEliminacionNegocio({ confirmacion: A.slug })).toEqual(
      { ok: true },
    );

    expect(await obtenerNegocioPublico(A.slug)).toBeNull();
    expect(
      await obtenerDisponibilidadPublica(A.slug, {
        servicioId: A.servicio,
        desde: fechaCita,
        hasta: fechaCita,
      }),
    ).toBeNull();
    expect(await reservar("12:00", telefonoColombiano())).toMatchObject({
      ok: false,
      codigo: "negocio_no_encontrado",
    });
    const [pendientes] = await filasMigracion(
      db()`select
        (select count(*)::int from public.appointments where business_id = ${A.negocio}::uuid and estado = 'confirmada') as citas,
        (select count(*)::int from public.reminders where business_id = ${A.negocio}::uuid and estado = 'programado') as avisos`,
    );
    expect(pendientes).toEqual({ citas: 0, avisos: 0 });

    await db()`select private.purgar_negocios_eliminados()`;
    const existe = async (id: string) =>
      (
        await filasMigracion(
          db()`select 1 as x from public.businesses where id = ${id}::uuid`,
        )
      ).length === 1;
    expect(await existe(A.negocio)).toBe(true);

    await db()`update public.businesses set eliminar_despues_de = now() - interval '1 minute' where id = ${A.negocio}::uuid`;
    await db()`select private.purgar_negocios_eliminados()`;
    expect(await existe(A.negocio)).toBe(false);
    expect(await existe(B.negocio)).toBe(true);

    // Ninguna tabla con business_id conserva filas, incluidas las futuras.
    const tablas = await filasMigracion<{ tabla: string }>(
      db()`select c.table_name as tabla from information_schema.columns c
        join information_schema.tables t using (table_schema, table_name)
        where c.table_schema = 'public' and c.column_name = 'business_id' and t.table_type = 'BASE TABLE'`,
    );
    expect(tablas.length).toBeGreaterThanOrEqual(13);
    for (const { tabla } of tablas) {
      const filas = await filasMigracion(
        db()`select 1 as x from public.${db()(tabla)} where business_id = ${A.negocio}::uuid limit 1`,
      );
      expect(filas, tabla).toHaveLength(0);
    }
    const cuentas = await filasMigracion<{ id: string }>(
      db()`select id from auth.users where id = any(${[A.dueno, staff]}::uuid[])`,
    );
    expect(cuentas).toEqual([{ id: staff }]);
  });

  it("los roles de la app no ejecutan la purga", async () => {
    await esperarCodigoError(
      conUsuario(B.dueno, (base) =>
        base.execute(sql`select private.purgar_negocios_eliminados()`),
      ),
      "42501",
    );
  });
});
