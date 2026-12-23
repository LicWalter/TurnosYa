import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Sql } from "postgres";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leerErrorBd } from "@/lib/db/errores";
import { obtenerSqlRuntime, type BaseDatos } from "@/lib/db";
import { conAnonimo, conUsuario } from "@/lib/db/tenant";
import { crearUsuarioAuth } from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

const usuarios = {
  ownerNuevo: randomUUID(),
  ownerB: randomUUID(),
  sinNegocio: randomUUID(),
  concurrente: randomUUID(),
};

const idsCreados: { negocios: string[]; usuarios: string[] } = {
  negocios: [],
  usuarios: Object.values(usuarios),
};

let sqlMigracion: Sql | undefined;
let listo = false;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
}

async function crearNegocioComo(
  db: BaseDatos,
  nombre: string,
  slug: string,
): Promise<string> {
  const resultado = await db.execute(
    sql`select public.crear_negocio_inicial(${nombre}, ${slug}) as id`,
  );
  const filas = Array.from(resultado as unknown as readonly { id: string }[]);
  expect(filas).toHaveLength(1);
  return filas[0].id;
}

beforeAll(async () => {
  const runtimeUrl = process.env.DATABASE_URL;
  const migracionUrl = process.env.MIGRATION_DATABASE_URL;
  if (!runtimeUrl || !migracionUrl) {
    throw new Error(
      "Faltan DATABASE_URL y/o MIGRATION_DATABASE_URL. Complétalas en .env.local o en el entorno antes de ejecutar npm run test:db.",
    );
  }

  sqlMigracion = postgres(migracionUrl, { max: 1, ssl: "require" });

  const [funcion] = await sqlMig()<{ nombre: string | null }[]>`
    select to_regprocedure('public.crear_negocio_inicial(text, text)')::text as nombre
  `;
  if (!funcion.nombre) {
    throw new Error(
      "Falta la función crear_negocio_inicial. Ejecuta npm run db:migrate antes de npm run test:db.",
    );
  }

  await crearUsuarioAuth(
    sqlMig(),
    usuarios.ownerNuevo,
    `owner-nuevo-${runId}@ejemplo.test`,
  );
  await crearUsuarioAuth(
    sqlMig(),
    usuarios.ownerB,
    `owner-b-${runId}@ejemplo.test`,
  );
  await crearUsuarioAuth(
    sqlMig(),
    usuarios.sinNegocio,
    `sin-negocio-${runId}@ejemplo.test`,
  );
  await crearUsuarioAuth(
    sqlMig(),
    usuarios.concurrente,
    `concurrente-${runId}@ejemplo.test`,
  );

  // El dueño B ya tiene un negocio creado por fixture.
  const negocioB = randomUUID();
  idsCreados.negocios.push(negocioB);
  await sqlMig()`
    insert into public.businesses (id, nombre, slug)
    values (${negocioB}::uuid, ${`Negocio B ${runId}`}, ${`negocio-b-${runId}`})
  `;
  await sqlMig()`
    insert into public.members (business_id, user_id, rol, nombre, es_atendible, activo)
    values (${negocioB}::uuid, ${usuarios.ownerB}::uuid, 'owner', ${`Dueña B ${runId}`}, true, true)
  `;
  await sqlMig()`
    insert into public.subscriptions (business_id, plan, estado)
    values (${negocioB}::uuid, 'gratis', 'prueba')
  `;

  listo = true;
});

afterAll(async () => {
  if (!sqlMigracion) {
    return;
  }
  try {
    if (listo && idsCreados.negocios.length > 0) {
      for (const negocioId of idsCreados.negocios) {
        await sqlMig()`
          delete from public.subscriptions where business_id = ${negocioId}::uuid
        `;
        await sqlMig()`
          delete from public.members where business_id = ${negocioId}::uuid
        `;
        await sqlMig()`
          delete from public.businesses where id = ${negocioId}::uuid
        `;
      }
    }
    for (const usuarioId of idsCreados.usuarios) {
      await sqlMig()`
        delete from auth.users where id = ${usuarioId}::uuid
      `;
    }
  } finally {
    await sqlMigracion.end();
    sqlMigracion = undefined;
  }
});

describe("RPC crear_negocio_inicial", () => {
  it("un usuario sin negocio crea negocio, miembro dueño y suscripción Gratis en una transacción", async () => {
    const slug = `spa-nuevo-${runId}`;
    const nombre = `Spa Nuevo ${runId}`;

    const negocioId = await conUsuario(usuarios.ownerNuevo, (db) =>
      crearNegocioComo(db, nombre, slug),
    );
    idsCreados.negocios.push(negocioId);

    const [negocio] = await sqlMig()<
      {
        nombre: string;
        slug: string;
        zona_horaria: string;
        moneda: string;
        slot_interval_min: number;
        min_advance_min: number;
        max_advance_days: number;
        whatsapp_habilitado: boolean;
      }[]
    >`
      select nombre, slug, zona_horaria, moneda, slot_interval_min,
             min_advance_min, max_advance_days, whatsapp_habilitado
      from public.businesses
      where id = ${negocioId}::uuid
    `;
    expect(negocio).toMatchObject({
      nombre,
      slug,
      zona_horaria: "America/Bogota",
      moneda: "COP",
      slot_interval_min: 15,
      min_advance_min: 30,
      max_advance_days: 60,
      whatsapp_habilitado: false,
    });

    const miembros = await sqlMig()<
      {
        business_id: string;
        user_id: string;
        rol: string;
        nombre: string;
        correo: string;
        estado_invitacion: string;
        es_atendible: boolean;
        activo: boolean;
      }[]
    >`
      select business_id, user_id, rol, nombre, correo, estado_invitacion,
             es_atendible, activo
      from public.members
      where business_id = ${negocioId}::uuid
    `;
    expect(miembros).toHaveLength(1);
    expect(miembros[0]).toMatchObject({
      business_id: negocioId,
      user_id: usuarios.ownerNuevo,
      rol: "owner",
      nombre: `owner-nuevo-${runId}`,
      correo: `owner-nuevo-${runId}@ejemplo.test`,
      estado_invitacion: "aceptada",
      es_atendible: true,
      activo: true,
    });

    const suscripciones = await sqlMig()<
      { business_id: string; plan: string; estado: string }[]
    >`
      select business_id, plan, estado
      from public.subscriptions
      where business_id = ${negocioId}::uuid
    `;
    expect(suscripciones).toEqual([
      { business_id: negocioId, plan: "gratis", estado: "prueba" },
    ]);
  });

  it("el dueño ve su negocio y su suscripción, y el dueño B no ve nada ajeno", async () => {
    const [negocioA] = await sqlMig()<{ id: string }[]>`
      select b.id
      from public.businesses as b
      join public.members as m on m.business_id = b.id
      where m.user_id = ${usuarios.ownerNuevo}::uuid
      limit 1
    `;
    expect(negocioA?.id).toBeTruthy();

    const vistosPorA = await conUsuario(usuarios.ownerNuevo, async (db) => {
      const negocios = await db.execute(
        sql`select id from public.businesses order by creado_en`,
      );
      const suscripciones = await db.execute(
        sql`select business_id from public.subscriptions`,
      );
      const miembros = await db.execute(
        sql`select business_id from public.members`,
      );
      return {
        negocios: Array.from(negocios as unknown as readonly { id: string }[]),
        suscripciones: Array.from(
          suscripciones as unknown as readonly { business_id: string }[],
        ),
        miembros: Array.from(
          miembros as unknown as readonly { business_id: string }[],
        ),
      };
    });
    expect(vistosPorA.negocios.map((n) => n.id)).toEqual([negocioA.id]);
    expect(
      vistosPorA.suscripciones.every((s) => s.business_id === negocioA.id),
    ).toBe(true);
    expect(
      vistosPorA.miembros.every((m) => m.business_id === negocioA.id),
    ).toBe(true);

    const vistosPorB = await conUsuario(usuarios.ownerB, async (db) => {
      const negocios = await db.execute(sql`select id from public.businesses`);
      const negociosLista = Array.from(
        negocios as unknown as readonly { id: string }[],
      );
      return negociosLista;
    });
    expect(vistosPorB.some((n) => n.id === negocioA.id)).toBe(false);
    expect(vistosPorB.some((n) => n.id === idsCreados.negocios[0])).toBe(true);
  });

  it("rechaza un segundo negocio para el mismo usuario sin crear filas", async () => {
    const antes = await sqlMig()<{ negocios: number; miembros: number }[]>`
      select
        (select count(*)::int from public.businesses) as negocios,
        (select count(*)::int from public.members) as miembros
    `;

    let capturado: unknown;
    try {
      await conUsuario(usuarios.ownerNuevo, (db) =>
        crearNegocioComo(db, "Otro negocio", `otro-${runId}`),
      );
    } catch (error) {
      capturado = error;
    }
    const datos = leerErrorBd(capturado);
    expect(datos.code).toBe("P0001");
    expect(datos.message).toBe("ya_tiene_negocio");

    const despues = await sqlMig()<{ negocios: number; miembros: number }[]>`
      select
        (select count(*)::int from public.businesses) as negocios,
        (select count(*)::int from public.members) as miembros
    `;
    expect(despues[0]).toEqual(antes[0]);
  });

  it("serializa dos altas concurrentes del mismo usuario y solo crea un negocio", async () => {
    const runtimeUrl = process.env.DATABASE_URL;
    if (!runtimeUrl) {
      throw new Error("Falta DATABASE_URL para la prueba de concurrencia.");
    }
    const clienteA = postgres(runtimeUrl, {
      max: 1,
      prepare: false,
      ssl: "require",
    });
    const clienteB = postgres(runtimeUrl, {
      max: 1,
      prepare: false,
      ssl: "require",
    });

    const alta = (
      cliente: Sql,
      nombre: string,
      slug: string,
    ): Promise<string> =>
      cliente.begin(async (tx) => {
        await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: usuarios.concurrente })}, true)`;
        await tx.unsafe("set local role authenticated");
        const filas = await tx<{ id: string }[]>`
          select public.crear_negocio_inicial(${nombre}, ${slug}) as id
        `;
        return filas[0].id;
      });

    try {
      const resultados = await Promise.allSettled([
        alta(clienteA, `Concurrente A ${runId}`, `concurrente-a-${runId}`),
        alta(clienteB, `Concurrente B ${runId}`, `concurrente-b-${runId}`),
      ]);
      const exitosos = resultados.filter(
        (resultado): resultado is PromiseFulfilledResult<string> =>
          resultado.status === "fulfilled",
      );
      const fallidos = resultados.filter(
        (resultado): resultado is PromiseRejectedResult =>
          resultado.status === "rejected",
      );

      expect(exitosos).toHaveLength(1);
      expect(fallidos).toHaveLength(1);
      const negocioId = exitosos[0].value;
      idsCreados.negocios.push(negocioId);

      const error = leerErrorBd(fallidos[0].reason);
      expect(error.code).toBe("P0001");
      expect(error.message).toBe("ya_tiene_negocio");

      const miembros = await sqlMig()<{ business_id: string }[]>`
        select business_id
          from public.members
         where user_id = ${usuarios.concurrente}::uuid
      `;
      expect(miembros).toEqual([{ business_id: negocioId }]);

      const [suscripciones] = await sqlMig()<{ total: number }[]>`
        select count(*)::int as total
          from public.subscriptions
         where business_id = ${negocioId}::uuid
      `;
      expect(suscripciones.total).toBe(1);
    } finally {
      await clienteA.end();
      await clienteB.end();
    }
  });

  it("revierte todo si el slug ya está en uso", async () => {
    const [existentes] = await sqlMig()<
      { negocios: number; miembros: number; suscripciones: number }[]
    >`
      select
        (select count(*)::int from public.businesses) as negocios,
        (select count(*)::int from public.members) as miembros,
        (select count(*)::int from public.subscriptions) as suscripciones
    `;

    let capturado: unknown;
    try {
      await conUsuario(usuarios.sinNegocio, (db) =>
        crearNegocioComo(
          db,
          `Negocio duplicado ${runId}`,
          `spa-nuevo-${runId}`,
        ),
      );
    } catch (error) {
      capturado = error;
    }
    const datos = leerErrorBd(capturado);
    expect(datos.code).toBe("P0001");
    expect(datos.message).toBe("slug_en_uso");

    const [despues] = await sqlMig()<
      { negocios: number; miembros: number; suscripciones: number }[]
    >`
      select
        (select count(*)::int from public.businesses) as negocios,
        (select count(*)::int from public.members) as miembros,
        (select count(*)::int from public.subscriptions) as suscripciones
    `;
    expect(despues).toEqual(existentes);

    const [membresia] = await sqlMig()<{ total: number }[]>`
      select count(*)::int as total
      from public.members
      where user_id = ${usuarios.sinNegocio}::uuid
    `;
    expect(membresia.total).toBe(0);
  });

  it("rechaza nombres y slugs inválidos con SQLSTATE 22023", async () => {
    const casos: Array<{ nombre: string; slug: string; mensaje: string }> = [
      { nombre: " ", slug: `valido-${runId}`, mensaje: "nombre_invalido" },
      { nombre: "A", slug: `valido-${runId}`, mensaje: "nombre_invalido" },
      {
        nombre: "N".repeat(81),
        slug: `valido-${runId}`,
        mensaje: "nombre_invalido",
      },
      { nombre: "Negocio", slug: "ab", mensaje: "slug_invalido" },
      { nombre: "Negocio", slug: "Con Mayúscula", mensaje: "slug_invalido" },
      { nombre: "Negocio", slug: "doble--guion", mensaje: "slug_invalido" },
      { nombre: "Negocio", slug: "-borde-", mensaje: "slug_invalido" },
      {
        nombre: "Negocio",
        slug: "a".repeat(49),
        mensaje: "slug_invalido",
      },
    ];

    for (const caso of casos) {
      let capturado: unknown;
      try {
        await conUsuario(usuarios.sinNegocio, (db) =>
          crearNegocioComo(db, caso.nombre, caso.slug),
        );
      } catch (error) {
        capturado = error;
      }
      const datos = leerErrorBd(capturado);
      expect(datos.code, JSON.stringify(caso)).toBe("22023");
      expect(datos.message, JSON.stringify(caso)).toBe(caso.mensaje);
    }

    const [membresia] = await sqlMig()<{ total: number }[]>`
      select count(*)::int as total
      from public.members
      where user_id = ${usuarios.sinNegocio}::uuid
    `;
    expect(membresia.total).toBe(0);
  });

  it("anon no puede ejecutar la RPC", async () => {
    let capturado: unknown;
    try {
      await conAnonimo((db) =>
        crearNegocioComo(db, "Negocio anónimo", `anon-${runId}`),
      );
    } catch (error) {
      capturado = error;
    }
    expect(leerErrorBd(capturado).code).toBe("42501");
  });

  it("app_runtime directo (sin SET ROLE) no puede ejecutar la RPC", async () => {
    let capturado: unknown;
    try {
      const runtime = obtenerSqlRuntime();
      await runtime`
        select public.crear_negocio_inicial(
          ${"Negocio directo"},
          ${`directo-${runId}`}
        )
      `;
    } catch (error) {
      capturado = error;
    }
    expect(leerErrorBd(capturado).code).toBe("42501");
  });

  it("sin auth.uid() la RPC responde no_autenticado", async () => {
    let capturado: unknown;
    try {
      await obtenerSqlRuntime().begin(async (tx) => {
        await tx`select set_config('request.jwt.claims', '{}', true)`;
        await tx.unsafe("set local role authenticated");
        await tx`
          select public.crear_negocio_inicial(
            ${"Negocio sin claim"},
            ${`sin-claim-${runId}`}
          )
        `;
      });
    } catch (error) {
      capturado = error;
    }
    const datos = leerErrorBd(capturado);
    expect(datos.code).toBe("28000");
    expect(datos.message).toBe("no_autenticado");
  });

  it("solo authenticated tiene EXECUTE sobre la RPC", async () => {
    const filas = await sqlMig()<{ rol: string; permite: boolean }[]>`
      select rol, has_function_privilege(
        rol::name,
        'public.crear_negocio_inicial(text, text)',
        'EXECUTE'
      ) as permite
      from unnest(array['anon', 'authenticated', 'app_runtime']) as rol
    `;
    const permisos = Object.fromEntries(
      filas.map((fila) => [fila.rol, fila.permite]),
    );
    expect(permisos).toEqual({
      anon: false,
      authenticated: true,
      app_runtime: false,
    });
  });

  it("los usuarios siguen sin poder insertar negocios directamente", async () => {
    let capturado: unknown;
    try {
      await conUsuario(usuarios.sinNegocio, (db) =>
        db.execute(
          sql`insert into public.businesses (nombre, slug) values (${"Directo"}, ${`directo-ins-${runId}`})`,
        ),
      );
    } catch (error) {
      capturado = error;
    }
    expect(leerErrorBd(capturado).code).toBe("42501");
  });
});
