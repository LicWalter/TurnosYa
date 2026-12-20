import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conAnonimo, conUsuario } from "@/lib/db/tenant";
import {
  crearBloqueoEnBd,
  crearTramoEnBd,
  eliminarBloqueoEnBd,
  eliminarTramoEnBd,
  listarBloqueosDeMiembroEnBd,
  listarTramosDeMiembroEnBd,
} from "@/features/horarios/repositorio";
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
    `horarios-owner-a-${runId}@ejemplo.test`,
  );
  await crearUsuarioAuth(
    sqlMig(),
    ids.usuarios.staffA,
    `horarios-staff-a-${runId}@ejemplo.test`,
  );
  await crearUsuarioAuth(
    sqlMig(),
    ids.usuarios.ownerB,
    `horarios-owner-b-${runId}@ejemplo.test`,
  );

  await sqlMig()`
    insert into public.businesses (id, nombre, slug)
    values
      (${ids.negocios.a}::uuid, ${`Horarios A ${runId}`}, ${`horarios-a-${runId}`}),
      (${ids.negocios.b}::uuid, ${`Horarios B ${runId}`}, ${`horarios-b-${runId}`})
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
        delete from public.working_hours
        where business_id in (${ids.negocios.a}::uuid, ${ids.negocios.b}::uuid)
      `;
      await sqlMig()`
        delete from public.time_off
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

describe("horarios semanales y bloqueos por negocio con RLS", () => {
  it("el dueño guarda tramos como hora local, permite varios por día y elimina", async () => {
    const manana = await conUsuario(ids.usuarios.ownerA, (db) =>
      crearTramoEnBd(db, ids.negocios.a, {
        miembroId: ids.miembros.staffA,
        diaSemana: 1,
        horaInicio: "09:00",
        horaFin: "12:00",
      }),
    );
    expect(manana).toMatchObject({
      memberId: ids.miembros.staffA,
      diaSemana: 1,
      horaInicio: "09:00",
      horaFin: "12:00",
    });
    if (!manana) {
      throw new Error("No se creó el tramo de la mañana.");
    }

    // Un tramo adyacente en el mismo día no se solapa y se acepta.
    const tarde = await conUsuario(ids.usuarios.ownerA, (db) =>
      crearTramoEnBd(db, ids.negocios.a, {
        miembroId: ids.miembros.staffA,
        diaSemana: 1,
        horaInicio: "12:00",
        horaFin: "17:30",
      }),
    );
    expect(tarde).toMatchObject({
      diaSemana: 1,
      horaInicio: "12:00",
      horaFin: "17:30",
    });

    // El mismo horario en otro día o para otro miembro sí se permite.
    const otroDia = await conUsuario(ids.usuarios.ownerA, (db) =>
      crearTramoEnBd(db, ids.negocios.a, {
        miembroId: ids.miembros.staffA,
        diaSemana: 2,
        horaInicio: "09:00",
        horaFin: "12:00",
      }),
    );
    const propioDueno = await conUsuario(ids.usuarios.ownerA, (db) =>
      crearTramoEnBd(db, ids.negocios.a, {
        miembroId: ids.miembros.ownerA,
        diaSemana: 1,
        horaInicio: "09:00",
        horaFin: "12:00",
      }),
    );
    expect(otroDia).not.toBeNull();
    expect(propioDueno).not.toBeNull();

    // En Postgres quedan como `time` local sin desplazamiento a UTC.
    const [guardado] = await sqlMig()<{ inicio: string; fin: string }[]>`
      select
        to_char(hora_inicio, 'HH24:MI') as inicio,
        to_char(hora_fin, 'HH24:MI') as fin
      from public.working_hours
      where id = ${manana.id}::uuid
    `;
    expect(guardado).toEqual({ inicio: "09:00", fin: "12:00" });

    const listados = await conUsuario(ids.usuarios.ownerA, (db) =>
      listarTramosDeMiembroEnBd(db, ids.negocios.a, ids.miembros.staffA),
    );
    expect(
      listados.map(
        (tramo) => `${tramo.diaSemana}:${tramo.horaInicio}-${tramo.horaFin}`,
      ),
    ).toEqual(["1:09:00-12:00", "1:12:00-17:30", "2:09:00-12:00"]);

    const eliminado = await conUsuario(ids.usuarios.ownerA, (db) =>
      eliminarTramoEnBd(db, ids.negocios.a, otroDia?.id ?? ""),
    );
    expect(eliminado).toEqual({
      id: otroDia?.id,
      memberId: ids.miembros.staffA,
    });

    const trasEliminar = await conUsuario(ids.usuarios.ownerA, (db) =>
      listarTramosDeMiembroEnBd(db, ids.negocios.a, ids.miembros.staffA),
    );
    expect(trasEliminar.map((tramo) => tramo.id)).toEqual([
      manana?.id,
      tarde?.id,
    ]);
  });

  it("rechaza tramos solapados del mismo miembro y día con 23P01", async () => {
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        crearTramoEnBd(db, ids.negocios.a, {
          miembroId: ids.miembros.staffA,
          diaSemana: 1,
          horaInicio: "11:30",
          horaFin: "13:00",
        }),
      ),
      "23P01",
    );

    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        crearTramoEnBd(db, ids.negocios.a, {
          miembroId: ids.miembros.staffA,
          diaSemana: 1,
          horaInicio: "09:00",
          horaFin: "12:00",
        }),
      ),
      "23P01",
    );

    // Nada se insertó por los intentos rechazados.
    const cantidad = await conUsuario(ids.usuarios.ownerA, (db) =>
      consultar<{ total: string }>(
        db,
        sql`select count(*)::text as total from public.working_hours`,
      ),
    );
    expect(cantidad).toEqual([{ total: "3" }]);
  });

  it("las restricciones de la tabla rechazan días u horas inválidas", async () => {
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
            insert into public.working_hours
              (business_id, member_id, dia_semana, hora_inicio, hora_fin)
            values
              (${ids.negocios.a}::uuid, ${ids.miembros.staffA}::uuid, 7, '09:00', '10:00')
          `,
        ),
      ),
      "23514",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
            insert into public.working_hours
              (business_id, member_id, dia_semana, hora_inicio, hora_fin)
            values
              (${ids.negocios.a}::uuid, ${ids.miembros.staffA}::uuid, 3, '12:00', '12:00')
          `,
        ),
      ),
      "23514",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerA, (db) =>
        consultar(
          db,
          sql`
            insert into public.time_off
              (business_id, member_id, inicio, fin)
            values
              (${ids.negocios.a}::uuid, ${ids.miembros.staffA}::uuid,
               '2030-05-10T15:00:00Z', '2030-05-10T14:00:00Z')
          `,
        ),
      ),
      "23514",
    );
  });

  it("el dueño guarda bloqueos como instantes UTC y los elimina", async () => {
    const inicio = new Date("2030-05-10T14:00:00.000Z");
    const fin = new Date("2030-05-10T16:30:00.000Z");

    const bloqueo = await conUsuario(ids.usuarios.ownerA, (db) =>
      crearBloqueoEnBd(db, ids.negocios.a, {
        miembroId: ids.miembros.staffA,
        inicio,
        fin,
        motivo: "Almuerzo",
      }),
    );
    expect(bloqueo).toMatchObject({
      memberId: ids.miembros.staffA,
      motivo: "Almuerzo",
    });
    if (!bloqueo) {
      throw new Error("No se creó el bloqueo.");
    }
    expect(bloqueo.inicio.toISOString()).toBe("2030-05-10T14:00:00.000Z");
    expect(bloqueo.fin.toISOString()).toBe("2030-05-10T16:30:00.000Z");

    // En Postgres queda como `timestamptz` en el mismo instante UTC.
    const [guardado] = await sqlMig()<{ inicio: string; fin: string }[]>`
      select
        to_char(inicio at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as inicio,
        to_char(fin at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as fin
      from public.time_off
      where id = ${bloqueo.id}::uuid
    `;
    expect(guardado).toEqual({
      inicio: "2030-05-10T14:00",
      fin: "2030-05-10T16:30",
    });

    const sinMotivo = await conUsuario(ids.usuarios.ownerA, (db) =>
      crearBloqueoEnBd(db, ids.negocios.a, {
        miembroId: ids.miembros.ownerA,
        inicio: new Date("2030-06-01T13:00:00.000Z"),
        fin: new Date("2030-06-01T14:00:00.000Z"),
        motivo: null,
      }),
    );
    expect(sinMotivo?.motivo).toBeNull();

    const listados = await conUsuario(ids.usuarios.ownerA, (db) =>
      listarBloqueosDeMiembroEnBd(db, ids.negocios.a, ids.miembros.staffA),
    );
    expect(listados.map((item) => item.id)).toEqual([bloqueo.id]);
    expect(listados[0]?.inicio.toISOString()).toBe("2030-05-10T14:00:00.000Z");

    const eliminado = await conUsuario(ids.usuarios.ownerA, (db) =>
      eliminarBloqueoEnBd(db, ids.negocios.a, bloqueo.id),
    );
    expect(eliminado).toEqual({
      id: bloqueo.id,
      memberId: ids.miembros.staffA,
    });

    const trasEliminar = await conUsuario(ids.usuarios.ownerA, (db) =>
      listarBloqueosDeMiembroEnBd(db, ids.negocios.a, ids.miembros.staffA),
    );
    expect(trasEliminar).toEqual([]);
  });

  it("un staff solo lee sus propios horarios y bloqueos y no puede escribirlos", async () => {
    const tramoStaff = await conUsuario(ids.usuarios.ownerA, (db) =>
      listarTramosDeMiembroEnBd(db, ids.negocios.a, ids.miembros.staffA),
    );
    expect(tramoStaff.length).toBeGreaterThan(0);
    const idTramoStaff = tramoStaff[0]?.id;
    if (!idTramoStaff) {
      throw new Error("Falta un tramo del staff para la prueba.");
    }

    const bloqueoStaff = await conUsuario(ids.usuarios.ownerA, (db) =>
      crearBloqueoEnBd(db, ids.negocios.a, {
        miembroId: ids.miembros.staffA,
        inicio: new Date("2030-07-01T15:00:00.000Z"),
        fin: new Date("2030-07-01T16:00:00.000Z"),
        motivo: "Descanso",
      }),
    );
    expect(bloqueoStaff).not.toBeNull();
    if (!bloqueoStaff) {
      throw new Error("No se creó el bloqueo del staff.");
    }
    const bloqueoDueno = await conUsuario(ids.usuarios.ownerA, (db) =>
      crearBloqueoEnBd(db, ids.negocios.a, {
        miembroId: ids.miembros.ownerA,
        inicio: new Date("2030-07-02T15:00:00.000Z"),
        fin: new Date("2030-07-02T16:00:00.000Z"),
        motivo: "Diligencia",
      }),
    );
    expect(bloqueoDueno).not.toBeNull();

    const lecturaStaff = await conUsuario(ids.usuarios.staffA, async (db) => {
      const propios = await listarTramosDeMiembroEnBd(
        db,
        ids.negocios.a,
        ids.miembros.staffA,
      );
      const ajenos = await listarTramosDeMiembroEnBd(
        db,
        ids.negocios.a,
        ids.miembros.ownerA,
      );
      const bloqueosPropios = await listarBloqueosDeMiembroEnBd(
        db,
        ids.negocios.a,
        ids.miembros.staffA,
      );
      const bloqueosAjenos = await listarBloqueosDeMiembroEnBd(
        db,
        ids.negocios.a,
        ids.miembros.ownerA,
      );
      // Aunque cambie el negocio en la consulta, RLS no le muestra datos de B.
      const deNegocioB = await listarTramosDeMiembroEnBd(
        db,
        ids.negocios.b,
        ids.miembros.ownerB,
      );
      return {
        propios,
        ajenos,
        bloqueosPropios,
        bloqueosAjenos,
        deNegocioB,
      };
    });

    expect(lecturaStaff.propios.map((tramo) => tramo.id)).toEqual(
      tramoStaff.map((tramo) => tramo.id),
    );
    expect(lecturaStaff.ajenos).toEqual([]);
    expect(lecturaStaff.bloqueosPropios.map((item) => item.id)).toEqual([
      bloqueoStaff.id,
    ]);
    expect(lecturaStaff.bloqueosAjenos).toEqual([]);
    expect(lecturaStaff.deNegocioB).toEqual([]);

    // El staff no puede crear ni eliminar tramos ni bloqueos (RLS 42501).
    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        crearTramoEnBd(db, ids.negocios.a, {
          miembroId: ids.miembros.staffA,
          diaSemana: 4,
          horaInicio: "08:00",
          horaFin: "09:00",
        }),
      ),
      "42501",
    );
    await esperarCodigoError(
      conUsuario(ids.usuarios.staffA, (db) =>
        crearBloqueoEnBd(db, ids.negocios.a, {
          miembroId: ids.miembros.staffA,
          inicio: new Date("2030-07-03T15:00:00.000Z"),
          fin: new Date("2030-07-03T16:00:00.000Z"),
          motivo: "Intento staff",
        }),
      ),
      "42501",
    );

    const eliminacionTramo = await conUsuario(ids.usuarios.staffA, (db) =>
      eliminarTramoEnBd(db, ids.negocios.a, idTramoStaff),
    );
    const eliminacionBloqueo = await conUsuario(ids.usuarios.staffA, (db) =>
      eliminarBloqueoEnBd(db, ids.negocios.a, bloqueoStaff.id),
    );
    expect(eliminacionTramo).toBeNull();
    expect(eliminacionBloqueo).toBeNull();

    const [sigueTramo] = await sqlMig()<{ id: string }[]>`
      select id from public.working_hours where id = ${idTramoStaff}::uuid
    `;
    const [sigueBloqueo] = await sqlMig()<{ id: string }[]>`
      select id from public.time_off where id = ${bloqueoStaff.id}::uuid
    `;
    expect(sigueTramo?.id).toBe(idTramoStaff);
    expect(sigueBloqueo?.id).toBe(bloqueoStaff.id);
  });

  it("el dueño B no ve ni modifica horarios de A y anon no accede", async () => {
    const [tramoA] = await sqlMig()<{ id: string }[]>`
      select id from public.working_hours
      where business_id = ${ids.negocios.a}::uuid
      limit 1
    `;
    const [bloqueoA] = await sqlMig()<{ id: string }[]>`
      select id from public.time_off
      where business_id = ${ids.negocios.a}::uuid
      limit 1
    `;
    expect(tramoA).toBeTruthy();
    expect(bloqueoA).toBeTruthy();

    const comoB = await conUsuario(ids.usuarios.ownerB, async (db) => {
      const tramosDeA = await listarTramosDeMiembroEnBd(
        db,
        ids.negocios.a,
        ids.miembros.staffA,
      );
      const bloqueosDeA = await listarBloqueosDeMiembroEnBd(
        db,
        ids.negocios.a,
        ids.miembros.staffA,
      );
      const crearParaA = await crearTramoEnBd(db, ids.negocios.a, {
        miembroId: ids.miembros.staffA,
        diaSemana: 5,
        horaInicio: "08:00",
        horaFin: "09:00",
      });
      const crearBloqueoParaA = await crearBloqueoEnBd(db, ids.negocios.a, {
        miembroId: ids.miembros.staffA,
        inicio: new Date("2030-08-01T15:00:00.000Z"),
        fin: new Date("2030-08-01T16:00:00.000Z"),
        motivo: "Intruso",
      });
      const borrarTramoDeA = await eliminarTramoEnBd(
        db,
        ids.negocios.a,
        tramoA.id,
      );
      const borrarBloqueoDeA = await eliminarBloqueoEnBd(
        db,
        ids.negocios.a,
        bloqueoA.id,
      );
      const todoTramos = await consultar<{ id: string }>(
        db,
        sql`select id from public.working_hours`,
      );
      const todoBloqueos = await consultar<{ id: string }>(
        db,
        sql`select id from public.time_off`,
      );
      return {
        tramosDeA,
        bloqueosDeA,
        crearParaA,
        crearBloqueoParaA,
        borrarTramoDeA,
        borrarBloqueoDeA,
        todoTramos,
        todoBloqueos,
      };
    });

    expect(comoB.tramosDeA).toEqual([]);
    expect(comoB.bloqueosDeA).toEqual([]);
    expect(comoB.crearParaA).toBeNull();
    expect(comoB.crearBloqueoParaA).toBeNull();
    expect(comoB.borrarTramoDeA).toBeNull();
    expect(comoB.borrarBloqueoDeA).toBeNull();
    expect(comoB.todoTramos).toEqual([]);
    expect(comoB.todoBloqueos).toEqual([]);

    // Incluso un INSERT directo en el negocio ajeno es rechazado por RLS.
    await esperarCodigoError(
      conUsuario(ids.usuarios.ownerB, (db) =>
        consultar(
          db,
          sql`
            insert into public.working_hours
              (business_id, member_id, dia_semana, hora_inicio, hora_fin)
            values
              (${ids.negocios.a}::uuid, ${ids.miembros.staffA}::uuid, 5, '08:00', '09:00')
          `,
        ),
      ),
      "42501",
    );

    const [persisteTramo] = await sqlMig()<{ id: string }[]>`
      select id from public.working_hours where id = ${tramoA.id}::uuid
    `;
    const [persisteBloqueo] = await sqlMig()<{ id: string }[]>`
      select id from public.time_off where id = ${bloqueoA.id}::uuid
    `;
    expect(persisteTramo?.id).toBe(tramoA.id);
    expect(persisteBloqueo?.id).toBe(bloqueoA.id);

    await esperarCodigoError(
      conAnonimo((db) =>
        consultar(db, sql`select id from public.working_hours limit 1`),
      ),
      "42501",
    );
    await esperarCodigoError(
      conAnonimo((db) =>
        consultar(db, sql`select id from public.time_off limit 1`),
      ),
      "42501",
    );
  });
});
