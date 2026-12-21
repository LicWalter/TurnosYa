import { and, asc, eq, gte, lt } from "drizzle-orm";
import type { BaseDatos } from "@/lib/db";
import { appointments, customers, members } from "@/lib/db/schema";
import { precioCopACentavos } from "@/features/servicios/precio";
import { esTransicionValida } from "./estado";
import type { CitaAgenda, DatosCambioEstadoCita, EstadoCita } from "./types";

export interface ContextoAgenda {
  negocioId: string;
  rol: "owner" | "staff";
  miembroId: string;
}

/**
 * Operaciones de datos de la agenda. Siempre reciben una conexion abierta
 * como el usuario autenticado (RLS activa) y el negocio derivado de la
 * sesion; nunca aceptan `business_id` desde el cliente. El owner ve todas las
 * citas de su negocio; el staff solo las asignadas a su propio miembro.
 */

const camposBase = {
  id: appointments.id,
  inicio: appointments.inicio,
  fin: appointments.fin,
  estado: appointments.estado,
  servicioNombre: appointments.servicioNombre,
  duracionMin: appointments.duracionMin,
  precioCentavos: appointments.precioCentavos,
  precioFinalCentavos: appointments.precioFinalCentavos,
  memberId: appointments.memberId,
  profesionalNombre: members.nombre,
  origen: appointments.origen,
};

interface FilaBase {
  id: string;
  inicio: Date;
  fin: Date;
  estado: string;
  servicioNombre: string;
  duracionMin: number;
  precioCentavos: number;
  precioFinalCentavos: number | null;
  memberId: string;
  profesionalNombre: string;
  origen: string;
}

function mapearCita(
  fila: FilaBase,
  clienteNombre: string | null,
  clienteTelefono: string | null,
): CitaAgenda {
  return {
    id: fila.id,
    inicio: fila.inicio.toISOString(),
    fin: fila.fin.toISOString(),
    estado: fila.estado as EstadoCita,
    servicioNombre: fila.servicioNombre,
    duracionMin: fila.duracionMin,
    precioCentavos: fila.precioCentavos,
    precioFinalCentavos: fila.precioFinalCentavos,
    memberId: fila.memberId,
    profesionalNombre: fila.profesionalNombre,
    clienteNombre,
    clienteTelefono,
    origen: fila.origen === "panel" ? "panel" : "publico",
  };
}

function condicionesDeCita(
  contexto: ContextoAgenda,
  citaId?: string,
): ReturnType<typeof eq>[] {
  const condiciones: ReturnType<typeof eq>[] = [
    eq(appointments.businessId, contexto.negocioId),
  ];
  if (citaId) {
    condiciones.push(eq(appointments.id, citaId));
  }
  if (contexto.rol === "staff") {
    condiciones.push(eq(appointments.memberId, contexto.miembroId));
  }
  return condiciones;
}

export async function listarCitasDeNegocioEnRango(
  db: BaseDatos,
  contexto: ContextoAgenda,
  inicio: Date,
  fin: Date,
): Promise<CitaAgenda[]> {
  const condiciones = [
    ...condicionesDeCita(contexto),
    gte(appointments.inicio, inicio),
    lt(appointments.inicio, fin),
  ];

  if (contexto.rol === "owner") {
    const filas = await db
      .select({
        ...camposBase,
        clienteNombre: customers.nombre,
        clienteTelefono: customers.telefono,
      })
      .from(appointments)
      .innerJoin(
        members,
        and(
          eq(members.id, appointments.memberId),
          eq(members.businessId, appointments.businessId),
        ),
      )
      .leftJoin(
        customers,
        and(
          eq(customers.id, appointments.customerId),
          eq(customers.businessId, appointments.businessId),
        ),
      )
      .where(and(...condiciones))
      .orderBy(asc(appointments.inicio), asc(appointments.id));
    return filas.map((fila) =>
      mapearCita(
        fila,
        fila.clienteNombre ?? null,
        fila.clienteTelefono ?? null,
      ),
    );
  }

  // El staff nunca consulta la tabla de clientes: la politica RLS la reserva
  // al dueño y la agenda del staff no necesita datos personales del cliente.
  const filas = await db
    .select(camposBase)
    .from(appointments)
    .innerJoin(
      members,
      and(
        eq(members.id, appointments.memberId),
        eq(members.businessId, appointments.businessId),
      ),
    )
    .where(and(...condiciones))
    .orderBy(asc(appointments.inicio), asc(appointments.id));
  return filas.map((fila) => mapearCita(fila, null, null));
}

async function obtenerCitaAgendaEnBd(
  db: BaseDatos,
  contexto: ContextoAgenda,
  citaId: string,
): Promise<CitaAgenda | null> {
  const condiciones = condicionesDeCita(contexto, citaId);

  if (contexto.rol === "owner") {
    const [fila] = await db
      .select({
        ...camposBase,
        clienteNombre: customers.nombre,
        clienteTelefono: customers.telefono,
      })
      .from(appointments)
      .innerJoin(
        members,
        and(
          eq(members.id, appointments.memberId),
          eq(members.businessId, appointments.businessId),
        ),
      )
      .leftJoin(
        customers,
        and(
          eq(customers.id, appointments.customerId),
          eq(customers.businessId, appointments.businessId),
        ),
      )
      .where(and(...condiciones))
      .limit(1);
    if (!fila) {
      return null;
    }
    return mapearCita(
      fila,
      fila.clienteNombre ?? null,
      fila.clienteTelefono ?? null,
    );
  }

  const [fila] = await db
    .select(camposBase)
    .from(appointments)
    .innerJoin(
      members,
      and(
        eq(members.id, appointments.memberId),
        eq(members.businessId, appointments.businessId),
      ),
    )
    .where(and(...condiciones))
    .limit(1);
  return fila ? mapearCita(fila, null, null) : null;
}

export type ResultadoTransicionBd =
  | { ok: true; cita: CitaAgenda }
  | { ok: false; motivo: "no_encontrada" | "transicion_invalida" };

/**
 * Cambia el estado de una cita de forma atomica. Bloquea la fila con
 * `FOR UPDATE`, valida la transicion en el servidor y, al atender, propone el
 * precio del snapshot si no se envia un ajuste. El trigger de la migracion
 * 0016 repite la regla en la base de datos como defensa adicional.
 */
export async function cambiarEstadoCitaEnBd(
  db: BaseDatos,
  contexto: ContextoAgenda,
  datos: DatosCambioEstadoCita,
): Promise<ResultadoTransicionBd> {
  const condiciones = condicionesDeCita(contexto, datos.id);
  const [actual] = await db
    .select({
      id: appointments.id,
      estado: appointments.estado,
      precioCentavos: appointments.precioCentavos,
      precioFinalCentavos: appointments.precioFinalCentavos,
    })
    .from(appointments)
    .where(and(...condiciones))
    .limit(1)
    .for("update");

  if (!actual) {
    return { ok: false, motivo: "no_encontrada" };
  }

  const estadoActual = actual.estado as EstadoCita;
  if (!esTransicionValida(estadoActual, datos.estado)) {
    return { ok: false, motivo: "transicion_invalida" };
  }

  let precioFinalCentavos: number | null = null;
  if (datos.estado === "atendida") {
    if (datos.precioFinalCop !== undefined) {
      precioFinalCentavos = precioCopACentavos(datos.precioFinalCop);
    } else if (
      estadoActual === "atendida" &&
      actual.precioFinalCentavos !== null
    ) {
      precioFinalCentavos = actual.precioFinalCentavos;
    } else {
      // Decision #10: al marcar atendida se propone el precio del snapshot.
      precioFinalCentavos = actual.precioCentavos;
    }
  }

  const [actualizada] = await db
    .update(appointments)
    .set({
      estado: datos.estado,
      precioFinalCentavos,
    })
    .where(and(...condiciones))
    .returning({ id: appointments.id });

  if (!actualizada) {
    return { ok: false, motivo: "no_encontrada" };
  }

  const cita = await obtenerCitaAgendaEnBd(db, contexto, datos.id);
  if (!cita) {
    return { ok: false, motivo: "no_encontrada" };
  }
  return { ok: true, cita };
}
