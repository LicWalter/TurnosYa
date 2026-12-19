import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conAnonimo, conUsuario } from "@/lib/db/tenant";
import { services } from "@/lib/db/schema";
import {
  actualizarServicioEnBd,
  cambiarEstadoServicioEnBd,
  crearServicioEnBd,
  listarServiciosDeNegocio,
} from "@/features/servicios/repositorio";
import {
  conectarMigracion,
  consultar,
  crearUsuarioAuth,
  esperarCodigoError,
} from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

const ids = {
  usuarios: {
    ownerA: randomUUID(),
    staffA: randomUUID(),
    ownerB: randomUUID(),
  },
  negocios: {
    a: randomUUID(),
    b: randomUUID(),
  },
  miembros: {
    ownerA: randomUUID(),
    staffA: randomUUID(),
    ownerB: randomUUID(),
  },
};

let sqlMigracion: Sql | undefined;
let listo = false;

function sqlMig(): Sql {
  if (!sqlMigracion) {
    throw new Error("La conexión de migración no está inicializada.");
  }
  return sqlMigracion;
}

beforeAll(async () => {
  sqlMigracion = conectarMigracion();

  await crearUsuarioAuth(
    sqlMig(),
    ids.usuarios.ownerA,
    `servicios-owner-a-${runId}@ejemplo.test`,
  );
  await crearUsuarioAuth(
    sqlMig(),
    ids.usuarios.staffA,
    `servicios-staff-a-${runId}@ejemplo.test`,
  );
  await crearUsuarioAuth(
    sqlMig(),
    ids.usuarios.ownerB,
    `servicios-owner-b-${runId}@ejemplo.test`,
  );

  await sqlMig()`
    insert into public.businesses (id, nombre, slug)
    values
      (${ids.negocios.a}::uuid, ${`Servicios A ${runId}`}, ${`servicios-a-${runId}`}),
      (${ids.negocios.b}::uuid, ${`Servicios B ${runId}`}, ${`servicios-b-${runId}`})
  `;

  await sqlMig()`
    insert into public.subscriptions (business_id, plan, estado)
    values
      (${ids.negocios.a}::uuid, 'gratis', 'prueba'),
      (${ids.negocios.b}::uuid, 'gratis', 'prueba')
  `;

  await sqlMig()`
    insert into public.members (id, business_id, user_id, rol, nombre)
    values
      (${ids.miembros.ownerA}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.ownerA}::uuid, 'owner', 'Owner A'),
      (${ids.miembros.staffA}::uuid, ${ids.negocios.a}::uuid, ${ids.usuarios.staffA}::uuid, 'staff', 'Staff A'),
      (${ids.miembros.ownerB}::uuid, ${ids.negocios.b}::uuid, ${ids.usuarios.ownerB}::uuid, 'owner', 'Owner B')
  `;

  listo = true;
});

afterAll(async () => {
  if (!sqlMigracion) {
    return;
  }
  try {
    if (listo) {
      await sqlMig()`
        delete from public.member_services
        where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
      `;
      await sqlMig()`
        delete from public.services
        where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
      `;
      await sqlMig()`
        delete from public.subscriptions
        where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
      `;
      await sqlMig()`
        delete from public.members
        where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
      `;
      await sqlMig()`
        delete from public.businesses
        where id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
      `;
      for (const usuarioId of Object.values(ids.usuarios)) {
        await sqlMig()`
          delete from auth.users where id = ${usuarioId}::uuid
        `;
      }
    }
  } finally {
    await sqlMigracion.end();
    sqlMigracion = undefined;
  }
});

describe("servicios por negocio y RLS", () => {
  it("el dueño crea, lista, edita y desactiva un servicio de su negocio", async () => {
    const creado = await conUsuario(ids.usuarios.ownerA, (db) =>
      crearServicioEnBd(db, ids.negocios.a, {
        nombre: "Corte clásico",
        duracionMin: 45,
        precioCop: 50000,
      }),
    );

    expect(creado).toMatchObject({
      nombre: "Corte clásico",
      duracionMin: 45,
      precioCentavos: 5_000_000,
      activo: true,
    });
    expect(creado.id).toBeTruthy();
    expect(creado.actualizadoEn).toBeInstanceOf(Date);

    const listados = await conUsuario(ids.usuarios.ownerA, (db) =>
      listarServiciosDeNegocio(db, ids.negocios.a),
    );
    expect(listados.map((servicio) => servicio.id)).toEqual([creado.id]);

    const actualizado = await conUsuario(ids.usuarios.ownerA, (db) =>
      actualizarServicioEnBd(db, ids.negocios.a, {
        id: creado.id,
        nombre: "Corte premium",
        duracionMin: 60,
        precioCop: 75000,
      }),
    );
    expect(actualizado).toMatchObject({
      id: creado.id,
      nombre: "Corte premium",
      duracionMin: 60,
      precioCentavos: 7_500_000,
      activo: true,
    });

    const desactivado = await conUsuario(ids.usuarios.ownerA, (db) =>
      cambiarEstadoServicioEnBd(db, ids.negocios.a, {
        id: creado.id,
        activo: false,
      }),
    );
    expect(desactivado).toMatchObject({
      id: creado.id,
      activo: false,
    });

    const persistido = await conUsuario(ids.usuarios.ownerA, (db) =>
      db
        .select({
          nombre: services.nombre,
          duracionMin: services.duracionMin,
          precioCentavos: services.precioCentavos,
          activo: services.activo,
        })
        .from(services)
        .where(eq(services.id, creado.id)),
    );
    expect(persistido).toEqual([
      {
        nombre: "Corte premium",
        duracionMin: 60,
        precioCentavos: 7_500_000,
        activo: false,
      },
    ]);

    // Un servicio inactivo sigue listado para el panel; solo se oculta al reservar.
    const listadosTrasDesactivar = await conUsuario(ids.usuarios.ownerA, (db) =>
      listarServiciosDeNegocio(db, ids.negocios.a),
    );
    expect(listadosTrasDesactivar.map((servicio) => servicio.id)).toEqual([
      creado.id,
    ]);
  });

  it("el negocio B no lee ni modifica el servicio de A", async () => {
    const [servicioA] = await sqlMig()<{ id: string }[]>`
      select id from public.services
      where business_id = ${ids.negocios.a}::uuid
      limit 1
    `;
    expect(servicioA).toBeTruthy();

    const lecturaB = await conUsuario(ids.usuarios.ownerB, async (db) => {
      const deA = await listarServiciosDeNegocio(db, ids.negocios.a);
      const deB = await listarServiciosDeNegocio(db, ids.negocios.b);
      const updateDeA = await actualizarServicioEnBd(db, ids.negocios.a, {
        id: servicioA.id,
        nombre: "Hackeado",
        duracionMin: 10,
        precioCop: 1,
      });
      const updateConNegocioB = await actualizarServicioEnBd(
        db,
        ids.negocios.b,
        {
          id: servicioA.id,
          nombre: "Hackeado",
          duracionMin: 10,
          precioCop: 1,
        },
      );
      const estadoDeA = await cambiarEstadoServicioEnBd(db, ids.negocios.a, {
        id: servicioA.id,
        activo: true,
      });
      return { deA, deB, updateDeA, updateConNegocioB, estadoDeA };
    });

    expect(lecturaB).toEqual({
      deA: [],
      deB: [],
      updateDeA: null,
      updateConNegocioB: null,
      estadoDeA: null,
    });

    const [persistido] = await sqlMig()<{ nombre: string; activo: boolean }[]>`
      select nombre, activo from public.services
      where id = ${servicioA.id}::uuid
    `;
    expect(persistido).toEqual({
      nombre: "Corte premium",
      activo: false,
    });

    // Tampoco puede insertar un servicio en el negocio A.
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerB, (db) =>
        crearServicioEnBd(db, ids.negocios.a, {
          nombre: "Intruso",
          duracionMin: 30,
          precioCop: 1000,
        }),
      ),
      "42501",
    );
  });

  it("un staff lee los servicios de su negocio pero no los crea ni modifica", async () => {
    const [servicioA] = await sqlMig()<{ id: string }[]>`
      select id from public.services
      where business_id = ${ids.negocios.a}::uuid
      limit 1
    `;

    const lecturaStaff = await conUsuario(ids.usuarios.staffA, async (db) => {
      const listados = await listarServiciosDeNegocio(db, ids.negocios.a);
      const update = await actualizarServicioEnBd(db, ids.negocios.a, {
        id: servicioA.id,
        nombre: "Cambio staff",
        duracionMin: 15,
        precioCop: 0,
      });
      const estado = await cambiarEstadoServicioEnBd(db, ids.negocios.a, {
        id: servicioA.id,
        activo: true,
      });
      return { listados, update, estado };
    });

    expect(lecturaStaff.listados.map((servicio) => servicio.id)).toEqual([
      servicioA.id,
    ]);
    expect(lecturaStaff.update).toBeNull();
    expect(lecturaStaff.estado).toBeNull();

    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        crearServicioEnBd(db, ids.negocios.a, {
          nombre: "Intento staff",
          duracionMin: 30,
          precioCop: 1000,
        }),
      ),
      "42501",
    );

    const [persistido] = await sqlMig()<{ nombre: string; activo: boolean }[]>`
      select nombre, activo from public.services
      where id = ${servicioA.id}::uuid
    `;
    expect(persistido).toEqual({
      nombre: "Corte premium",
      activo: false,
    });
  });

  it("un dueño ajeno no ve el servicio de A y anon no puede leer servicios", async () => {
    const comoB = await conUsuario(ids.usuarios.ownerB, (db) =>
      consultar<{ id: string }>(db, sql`select id from public.services`),
    );
    expect(comoB).toEqual([]);

    await esperarCodigoError(
      conAnonimo((db) =>
        consultar(db, sql`select id from public.services limit 1`),
      ),
      "42501",
    );
  });
});
