import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { BaseDatos } from "@/lib/db";
import { leerErrorBd } from "@/lib/db/errores";
import { members, memberServices, services } from "@/lib/db/schema";
import type { DerechosPlan, Plan } from "@/config/planes";
import {
  contarProfesionales,
  puedeAgregarProfesional,
} from "@/features/suscripcion/derechos";
import type { DatosActualizacionMiembro, DatosInvitacion } from "./schemas";
import type {
  EstadoInvitacion,
  InvitacionPendiente,
  MiembroEquipo,
  RolMiembro,
  ServicioEquipo,
} from "./types";

/**
 * Operaciones de datos del equipo. Siempre reciben una conexión abierta como
 * el usuario autenticado (rol `authenticated`, RLS activa) y el negocio
 * derivado de la sesión; nunca aceptan `business_id` del cliente.
 *
 * Las escrituras que dependen del límite de profesionales primero toman el
 * advisory lock transaccional del negocio (`equipo:<business_id>`), el mismo
 * que usa la RPC `aceptar_invitacion`, y vuelven a contar dentro de la
 * transacción. Así dos cambios concurrentes no pueden superar el cupo.
 */

const camposMiembro = {
  id: members.id,
  nombre: members.nombre,
  correo: members.correo,
  rol: members.rol,
  esAtendible: members.esAtendible,
  activo: members.activo,
  estadoInvitacion: members.estadoInvitacion,
  userId: members.userId,
  creadoEn: members.creadoEn,
};

interface FilaMiembro {
  id: string;
  nombre: string;
  correo: string | null;
  rol: string;
  esAtendible: boolean;
  activo: boolean;
  estadoInvitacion: string;
  userId: string | null;
  creadoEn: Date;
}

function normalizarMiembro(
  fila: FilaMiembro,
  servicioIds: string[],
): MiembroEquipo {
  const rol: RolMiembro = fila.rol === "owner" ? "owner" : "staff";
  const estadoInvitacion: EstadoInvitacion =
    fila.estadoInvitacion === "pendiente" ? "pendiente" : "aceptada";
  return {
    id: fila.id,
    nombre: fila.nombre,
    correo: fila.correo,
    rol,
    esAtendible: fila.esAtendible,
    activo: fila.activo,
    estadoInvitacion,
    userId: fila.userId,
    servicioIds,
    creadoEn: fila.creadoEn,
  };
}

export type ResultadoCreacionInvitacionBd =
  | { tipo: "ok"; miembro: MiembroEquipo }
  | { tipo: "limite"; plan: Plan; maxProfesionales: number }
  | { tipo: "correo_duplicado" };

export type ResultadoActualizacionBd =
  | { tipo: "ok"; miembro: MiembroEquipo }
  | { tipo: "no_encontrado" }
  | { tipo: "pendiente" }
  | { tipo: "dueno_no_desactivable" }
  | { tipo: "servicios_invalidos" }
  | { tipo: "limite"; plan: Plan; maxProfesionales: number };

/** Advisory lock transaccional del equipo; compartido con `aceptar_invitacion`. */
export async function bloquearEquipo(
  db: BaseDatos,
  negocioId: string,
): Promise<void> {
  await db.execute(
    sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${`equipo:${negocioId}`}, 0))`,
  );
}

export async function listarMiembrosDeNegocio(
  db: BaseDatos,
  negocioId: string,
): Promise<MiembroEquipo[]> {
  const filas = await db
    .select(camposMiembro)
    .from(members)
    .where(eq(members.businessId, negocioId))
    .orderBy(asc(members.creadoEn), asc(members.id));

  const asignaciones = await db
    .select({
      memberId: memberServices.memberId,
      serviceId: memberServices.serviceId,
    })
    .from(memberServices)
    .where(eq(memberServices.businessId, negocioId));

  const porMiembro = new Map<string, string[]>();
  for (const asignacion of asignaciones) {
    const lista = porMiembro.get(asignacion.memberId) ?? [];
    lista.push(asignacion.serviceId);
    porMiembro.set(asignacion.memberId, lista);
  }

  return filas.map((fila) =>
    normalizarMiembro(fila, porMiembro.get(fila.id) ?? []),
  );
}

export async function obtenerMiembroPropioEnBd(
  db: BaseDatos,
  negocioId: string,
  userId: string,
): Promise<MiembroEquipo | null> {
  const [fila] = await db
    .select(camposMiembro)
    .from(members)
    .where(
      and(
        eq(members.businessId, negocioId),
        eq(members.userId, userId),
        eq(members.activo, true),
      ),
    )
    .limit(1);

  if (!fila) {
    return null;
  }

  const asignaciones = await db
    .select({ serviceId: memberServices.serviceId })
    .from(memberServices)
    .where(
      and(
        eq(memberServices.businessId, negocioId),
        eq(memberServices.memberId, fila.id),
      ),
    );

  return normalizarMiembro(
    fila,
    asignaciones.map((asignacion) => asignacion.serviceId),
  );
}

export async function listarServiciosParaEquipo(
  db: BaseDatos,
  negocioId: string,
): Promise<ServicioEquipo[]> {
  return db
    .select({
      id: services.id,
      nombre: services.nombre,
      activo: services.activo,
    })
    .from(services)
    .where(eq(services.businessId, negocioId))
    .orderBy(desc(services.activo), asc(services.nombre), asc(services.id));
}

export async function contarProfesionalesEnBd(
  db: BaseDatos,
  negocioId: string,
): Promise<number> {
  const filas = await db
    .select({
      userId: members.userId,
      activo: members.activo,
      esAtendible: members.esAtendible,
    })
    .from(members)
    .where(eq(members.businessId, negocioId));
  return contarProfesionales(filas);
}

export async function crearInvitacionPendienteEnBd(
  db: BaseDatos,
  negocioId: string,
  derechos: DerechosPlan,
  datos: DatosInvitacion,
): Promise<ResultadoCreacionInvitacionBd> {
  await bloquearEquipo(db, negocioId);

  const profesionales = await contarProfesionalesEnBd(db, negocioId);
  if (!puedeAgregarProfesional(derechos, profesionales)) {
    return {
      tipo: "limite",
      plan: derechos.plan,
      maxProfesionales: derechos.maxProfesionales,
    };
  }

  const [existente] = await db
    .select({ id: members.id })
    .from(members)
    .where(
      and(eq(members.businessId, negocioId), eq(members.correo, datos.correo)),
    )
    .limit(1);
  if (existente) {
    return { tipo: "correo_duplicado" };
  }

  try {
    const [fila] = await db
      .insert(members)
      .values({
        businessId: negocioId,
        userId: null,
        correo: datos.correo,
        rol: "staff",
        nombre: datos.nombre,
        esAtendible: true,
        activo: false,
        estadoInvitacion: "pendiente",
      })
      .returning(camposMiembro);
    if (!fila) {
      throw new Error("La inserción de la invitación no devolvió la fila.");
    }
    return { tipo: "ok", miembro: normalizarMiembro(fila, []) };
  } catch (error) {
    if (leerErrorBd(error).code === "23505") {
      return { tipo: "correo_duplicado" };
    }
    throw error;
  }
}

export async function eliminarInvitacionPendienteEnBd(
  db: BaseDatos,
  negocioId: string,
  memberId: string,
): Promise<boolean> {
  const filas = await db
    .delete(members)
    .where(
      and(
        eq(members.id, memberId),
        eq(members.businessId, negocioId),
        eq(members.estadoInvitacion, "pendiente"),
        isNull(members.userId),
      ),
    )
    .returning({ id: members.id });
  return filas.length > 0;
}

export async function actualizarMiembroEnBd(
  db: BaseDatos,
  negocioId: string,
  derechos: DerechosPlan,
  datos: DatosActualizacionMiembro,
): Promise<ResultadoActualizacionBd> {
  await bloquearEquipo(db, negocioId);

  const [fila] = await db
    .select(camposMiembro)
    .from(members)
    .where(and(eq(members.id, datos.id), eq(members.businessId, negocioId)))
    .limit(1)
    .for("update");

  if (!fila) {
    return { tipo: "no_encontrado" };
  }
  if (fila.estadoInvitacion === "pendiente") {
    return { tipo: "pendiente" };
  }
  if (fila.rol === "owner" && !datos.activo) {
    return { tipo: "dueno_no_desactivable" };
  }

  const eraProfesional =
    fila.userId !== null &&
    fila.estadoInvitacion === "aceptada" &&
    fila.activo &&
    fila.esAtendible;
  const seraProfesional = datos.activo && datos.esAtendible;
  if (!eraProfesional && seraProfesional) {
    const profesionales = await contarProfesionalesEnBd(db, negocioId);
    if (!puedeAgregarProfesional(derechos, profesionales)) {
      return {
        tipo: "limite",
        plan: derechos.plan,
        maxProfesionales: derechos.maxProfesionales,
      };
    }
  }

  if (datos.serviceIds.length > 0) {
    const encontrados = await db
      .select({ id: services.id })
      .from(services)
      .where(
        and(
          eq(services.businessId, negocioId),
          inArray(services.id, datos.serviceIds),
        ),
      );
    if (encontrados.length !== datos.serviceIds.length) {
      return { tipo: "servicios_invalidos" };
    }
  }

  const [actualizado] = await db
    .update(members)
    .set({
      nombre: datos.nombre,
      activo: datos.activo,
      esAtendible: datos.esAtendible,
    })
    .where(and(eq(members.id, datos.id), eq(members.businessId, negocioId)))
    .returning(camposMiembro);

  if (!actualizado) {
    return { tipo: "no_encontrado" };
  }

  await db
    .delete(memberServices)
    .where(
      and(
        eq(memberServices.businessId, negocioId),
        eq(memberServices.memberId, datos.id),
      ),
    );

  if (datos.serviceIds.length > 0) {
    await db.insert(memberServices).values(
      datos.serviceIds.map((serviceId) => ({
        businessId: negocioId,
        memberId: datos.id,
        serviceId,
      })),
    );
  }

  return {
    tipo: "ok",
    miembro: normalizarMiembro(actualizado, datos.serviceIds),
  };
}

interface FilaInvitacionPendiente {
  member_id: string;
  negocio_nombre: string;
  rol: string;
  creado_en: Date | string;
}

export async function listarInvitacionesPendientesEnBd(
  db: BaseDatos,
): Promise<InvitacionPendiente[]> {
  const resultado = await db.execute(
    sql`select member_id, negocio_nombre, rol, creado_en from public.listar_invitaciones_pendientes()`,
  );
  const filas = Array.from(
    resultado as unknown as readonly FilaInvitacionPendiente[],
  );
  return filas.map((fila) => ({
    memberId: fila.member_id,
    negocioNombre: fila.negocio_nombre,
    rol: fila.rol === "owner" ? "owner" : "staff",
    creadoEn:
      fila.creado_en instanceof Date
        ? fila.creado_en
        : new Date(fila.creado_en),
  }));
}

export async function aceptarInvitacionEnBd(
  db: BaseDatos,
  memberId: string,
): Promise<string> {
  const resultado = await db.execute(
    sql`select public.aceptar_invitacion(${memberId}::uuid) as negocio_id`,
  );
  const filas = Array.from(
    resultado as unknown as readonly { negocio_id: string }[],
  );
  const negocioId = filas[0]?.negocio_id;
  if (!negocioId) {
    throw new Error("La aceptación de la invitación no devolvió el negocio.");
  }
  return negocioId;
}
