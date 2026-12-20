import { and, asc, eq } from "drizzle-orm";
import type { BaseDatos } from "@/lib/db";
import { members, timeOff, workingHours } from "@/lib/db/schema";
import { horaLocalDesdeBd } from "@/lib/fechas";
import type { DatosNuevoTramo } from "./schemas";
import type { BloqueoHorario, MiembroHorarios, TramoHorario } from "./types";

/**
 * Operaciones de datos de horarios semanales y bloqueos. Siempre reciben una
 * conexión abierta como el usuario autenticado (RLS activa) y el negocio
 * derivado de la sesión; nunca aceptan `business_id` del cliente.
 *
 * Las políticas RLS de `working_hours` y `time_off` permiten leer y gestionar
 * al dueño todas las filas del negocio y al `staff` solo leer las propias.
 * La exclusión `working_hours_sin_solapamiento_excl` impide tramos solapados
 * del mismo miembro y día (SQLSTATE `23P01`); los bloqueos solo exigen
 * `inicio < fin`.
 */

const camposTramo = {
  id: workingHours.id,
  memberId: workingHours.memberId,
  diaSemana: workingHours.diaSemana,
  horaInicio: workingHours.horaInicio,
  horaFin: workingHours.horaFin,
};

const camposBloqueo = {
  id: timeOff.id,
  memberId: timeOff.memberId,
  inicio: timeOff.inicio,
  fin: timeOff.fin,
  motivo: timeOff.motivo,
};

interface FilaTramo {
  id: string;
  memberId: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
}

interface FilaBloqueo {
  id: string;
  memberId: string;
  inicio: Date;
  fin: Date;
  motivo: string | null;
}

function normalizarTramo(fila: FilaTramo): TramoHorario {
  return {
    id: fila.id,
    memberId: fila.memberId,
    diaSemana: fila.diaSemana,
    horaInicio: horaLocalDesdeBd(fila.horaInicio),
    horaFin: horaLocalDesdeBd(fila.horaFin),
  };
}

function normalizarBloqueo(fila: FilaBloqueo): BloqueoHorario {
  return {
    id: fila.id,
    memberId: fila.memberId,
    inicio: fila.inicio,
    fin: fila.fin,
    motivo: fila.motivo,
  };
}

export async function obtenerMiembroHorariosEnBd(
  db: BaseDatos,
  negocioId: string,
  miembroId: string,
): Promise<MiembroHorarios | null> {
  const [fila] = await db
    .select({
      id: members.id,
      nombre: members.nombre,
      activo: members.activo,
      esAtendible: members.esAtendible,
    })
    .from(members)
    .where(and(eq(members.id, miembroId), eq(members.businessId, negocioId)))
    .limit(1);
  return fila ?? null;
}

export async function listarTramosDeMiembroEnBd(
  db: BaseDatos,
  negocioId: string,
  miembroId: string,
): Promise<TramoHorario[]> {
  const filas = await db
    .select(camposTramo)
    .from(workingHours)
    .where(
      and(
        eq(workingHours.businessId, negocioId),
        eq(workingHours.memberId, miembroId),
      ),
    )
    .orderBy(
      asc(workingHours.diaSemana),
      asc(workingHours.horaInicio),
      asc(workingHours.id),
    );
  return filas.map(normalizarTramo);
}

export async function listarBloqueosDeMiembroEnBd(
  db: BaseDatos,
  negocioId: string,
  miembroId: string,
): Promise<BloqueoHorario[]> {
  const filas = await db
    .select(camposBloqueo)
    .from(timeOff)
    .where(
      and(eq(timeOff.businessId, negocioId), eq(timeOff.memberId, miembroId)),
    )
    .orderBy(asc(timeOff.inicio), asc(timeOff.id));
  return filas.map(normalizarBloqueo);
}

/**
 * Crea un tramo semanal para un miembro del negocio de la sesión. Devuelve
 * `null` si el miembro no pertenece al negocio (o no es visible por RLS).
 * Un solapamiento lo rechaza la restricción de exclusión con `23P01`; las
 * horas se guardan como `time` local sin zona horaria.
 */
export async function crearTramoEnBd(
  db: BaseDatos,
  negocioId: string,
  datos: DatosNuevoTramo,
): Promise<TramoHorario | null> {
  const miembro = await obtenerMiembroHorariosEnBd(
    db,
    negocioId,
    datos.miembroId,
  );
  if (!miembro) {
    return null;
  }

  const [fila] = await db
    .insert(workingHours)
    .values({
      businessId: negocioId,
      memberId: datos.miembroId,
      diaSemana: datos.diaSemana,
      horaInicio: datos.horaInicio,
      horaFin: datos.horaFin,
    })
    .returning(camposTramo);
  if (!fila) {
    throw new Error("La inserción del tramo no devolvió la fila creada.");
  }
  return normalizarTramo(fila);
}

/**
 * Elimina un tramo del negocio de la sesión. Devuelve el `memberId` dueño
 * del tramo eliminado para revalidar su página, o `null` si no existe o RLS
 * no permite borrarlo.
 */
export async function eliminarTramoEnBd(
  db: BaseDatos,
  negocioId: string,
  id: string,
): Promise<{ id: string; memberId: string } | null> {
  const [fila] = await db
    .delete(workingHours)
    .where(and(eq(workingHours.id, id), eq(workingHours.businessId, negocioId)))
    .returning({ id: workingHours.id, memberId: workingHours.memberId });
  return fila ?? null;
}

export interface DatosNuevoBloqueoBd {
  miembroId: string;
  inicio: Date;
  fin: Date;
  motivo: string | null;
}

/**
 * Crea un bloqueo o descanso para un miembro del negocio de la sesión. Los
 * instantes se reciben ya convertidos a UTC; devuelve `null` si el miembro no
 * pertenece al negocio.
 */
export async function crearBloqueoEnBd(
  db: BaseDatos,
  negocioId: string,
  datos: DatosNuevoBloqueoBd,
): Promise<BloqueoHorario | null> {
  const miembro = await obtenerMiembroHorariosEnBd(
    db,
    negocioId,
    datos.miembroId,
  );
  if (!miembro) {
    return null;
  }

  const [fila] = await db
    .insert(timeOff)
    .values({
      businessId: negocioId,
      memberId: datos.miembroId,
      inicio: datos.inicio,
      fin: datos.fin,
      motivo: datos.motivo,
    })
    .returning(camposBloqueo);
  if (!fila) {
    throw new Error("La inserción del bloqueo no devolvió la fila creada.");
  }
  return normalizarBloqueo(fila);
}

export async function eliminarBloqueoEnBd(
  db: BaseDatos,
  negocioId: string,
  id: string,
): Promise<{ id: string; memberId: string } | null> {
  const [fila] = await db
    .delete(timeOff)
    .where(and(eq(timeOff.id, id), eq(timeOff.businessId, negocioId)))
    .returning({ id: timeOff.id, memberId: timeOff.memberId });
  return fila ?? null;
}
