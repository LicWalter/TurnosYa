import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SesionConNegocio } from "@/features/negocio/queries";
import { obtenerReporte } from "@/features/reportes/queries";
import {
  conectarMigracion,
  crearUsuarioAuth,
  telefonoColombiano,
} from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const AHORA = new Date("2026-12-15T12:00:00.000Z");

function crearFixture(letra: string) {
  return {
    dueno: randomUUID(),
    negocio: randomUUID(),
    miembro: randomUUID(),
    servicio: randomUUID(),
    cliente: randomUUID(),
    slug: `reportes-${letra}-${runId}`,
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

function sesion(
  usuarioId: string,
  negocioId: string,
  rol: "owner" | "staff" = "owner",
): SesionConNegocio {
  return {
    usuario: { id: usuarioId },
    contexto: { negocioId, rol },
  } as unknown as SesionConNegocio;
}

async function citaEn(
  f: typeof A,
  inicio: string,
  estado: string,
  precioFinal: number | null,
): Promise<void> {
  await db()`insert into public.appointments (business_id, customer_id, member_id, service_id,
      servicio_nombre, duracion_min, precio_centavos, precio_final_centavos, inicio, fin, estado)
    values (${f.negocio}::uuid, ${f.cliente}::uuid, ${f.miembro}::uuid, ${f.servicio}::uuid,
      'Corte', 30, 5000000, ${precioFinal}, ${inicio}::timestamptz,
      ${inicio}::timestamptz + interval '30 minutes', ${estado})`;
}

beforeAll(async () => {
  conexion = conectarMigracion();
  for (const f of [A, B]) {
    await crearUsuarioAuth(db(), f.dueno, `${f.slug}@ejemplo.test`);
    await db()`insert into public.businesses (id, nombre, slug) values (${f.negocio}::uuid, 'Estudio Reportes', ${f.slug})`;
    await db()`insert into public.subscriptions (business_id, plan, estado) values (${f.negocio}::uuid, 'pro', 'activa')`;
    await db()`insert into public.members (id, business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion)
      values (${f.miembro}::uuid, ${f.negocio}::uuid, ${f.dueno}::uuid, 'owner', 'Ana', true, true, 'aceptada')`;
    await db()`insert into public.services (id, business_id, nombre, duracion_min, precio_centavos, activo)
      values (${f.servicio}::uuid, ${f.negocio}::uuid, 'Corte', 30, 5000000, true)`;
    await db()`insert into public.customers (id, business_id, nombre, telefono)
      values (${f.cliente}::uuid, ${f.negocio}::uuid, ${`Cliente ${f.slug}`}, ${telefonoColombiano()})`;
  }
  await crearUsuarioAuth(db(), staff, `staff-${A.slug}@ejemplo.test`);
  await db()`insert into public.members (business_id, user_id, rol, nombre, activo, es_atendible, estado_invitacion)
    values (${A.negocio}::uuid, ${staff}::uuid, 'staff', 'Beto', true, false, 'aceptada')`;
  await citaEn(A, "2026-12-01T05:00:00Z", "atendida", 5_000_000);
  await citaEn(A, "2026-12-10T15:00:00Z", "atendida", 4_000_000);
  await citaEn(A, "2026-12-11T15:00:00Z", "no_asistio", null);
  await citaEn(A, "2026-12-12T15:00:00Z", "cancelada", null);
  await citaEn(A, "2026-12-01T04:00:00Z", "atendida", 7_000_000);
  await citaEn(B, "2026-12-10T15:00:00Z", "atendida", 99_000_000);
});

afterAll(async () => {
  if (!conexion) {
    return;
  }
  try {
    for (const tabla of [
      "appointments",
      "customers",
      "services",
      "subscriptions",
      "members",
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

describe("reportes", () => {
  it("suma solo el negocio propio y corta el mes en hora de Bogotá", async () => {
    const actual = await obtenerReporte(
      sesion(A.dueno, A.negocio),
      "mes",
      AHORA,
    );
    expect(actual).toMatchObject({
      tipo: "ok",
      reporte: {
        ingresosCentavos: 9_000_000,
        atendidas: 2,
        inasistencias: 1,
        clientes: [{ id: A.cliente, citas: 2 }],
      },
    });
    expect(
      await obtenerReporte(sesion(A.dueno, A.negocio), "mes-anterior", AHORA),
    ).toMatchObject({ reporte: { ingresosCentavos: 7_000_000 } });
  });

  it("el staff no accede y otro dueño no obtiene datos ajenos", async () => {
    expect(
      await obtenerReporte(sesion(staff, A.negocio, "staff"), "mes", AHORA),
    ).toEqual({ tipo: "sin_permiso" });
    // Aunque la sesión trajera un rol o negocio falsos, la RLS no entrega nada.
    await expect(
      obtenerReporte(sesion(staff, A.negocio), "mes", AHORA),
    ).rejects.toThrow("No se encontró un plan válido");
    await expect(
      obtenerReporte(sesion(B.dueno, A.negocio), "mes", AHORA),
    ).rejects.toThrow("No se encontró un plan válido");
  });

  it("exige Pro vigente", async () => {
    for (const [plan, estado] of [
      ["gratis", "activa"],
      ["basico", "activa"],
      ["pro", "vencida"],
    ]) {
      await db()`update public.subscriptions set plan = ${plan}, estado = ${estado} where business_id = ${A.negocio}::uuid`;
      expect(
        await obtenerReporte(sesion(A.dueno, A.negocio), "mes", AHORA),
      ).toEqual({ tipo: "plan" });
    }
  });
});
