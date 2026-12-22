import { and, asc, count, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import type { BaseDatos } from "@/lib/db";
import { appointments, customers, members } from "@/lib/db/schema";
import type { CriterioBusquedaClientes } from "./busqueda";
import type {
  CitaHistorial,
  ClienteDetalle,
  ClienteResumen,
  DatosActualizacionNotas,
} from "./types";

export interface ContextoClientes {
  negocioId: string;
  rol: "owner" | "staff";
}

/**
 * Operaciones de datos de clientes. Siempre reciben una conexión abierta con
 * el usuario autenticado (RLS activa) y el negocio derivado de la sesión;
 * nunca aceptan `business_id` desde el cliente.
 *
 * La RLS de `customers` solo permite leer y actualizar al dueño del negocio;
 * además, estas funciones rechazan al `staff` antes de consultar y filtran
 * siempre por `business_id`.
 */

const camposDetalle = {
  id: customers.id,
  nombre: customers.nombre,
  telefono: customers.telefono,
  correo: customers.correo,
  notas: customers.notas,
  autorizaDatos: customers.autorizaDatos,
  autorizaWhatsapp: customers.autorizaWhatsapp,
  anonimizadoEn: customers.anonimizadoEn,
  creadoEn: customers.creadoEn,
  actualizadoEn: customers.actualizadoEn,
};

interface FilaCliente {
  id: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  notas: string | null;
  autorizaDatos: boolean;
  autorizaWhatsapp: boolean;
  anonimizadoEn: Date | null;
  creadoEn: Date;
  actualizadoEn: Date;
}

function mapearCliente(fila: FilaCliente): ClienteDetalle {
  return {
    id: fila.id,
    nombre: fila.nombre,
    telefono: fila.telefono,
    correo: fila.correo,
    notas: fila.notas,
    autorizaDatos: fila.autorizaDatos,
    autorizaWhatsapp: fila.autorizaWhatsapp,
    anonimizado: fila.anonimizadoEn !== null,
    creadoEn: fila.creadoEn.toISOString(),
    actualizadoEn: fila.actualizadoEn.toISOString(),
  };
}

/**
 * Lista los clientes del negocio con su cantidad total de citas. Si hay
 * criterio de búsqueda, filtra por nombre o teléfono.
 */
export async function listarClientesEnBd(
  db: BaseDatos,
  contexto: ContextoClientes,
  criterio: CriterioBusquedaClientes,
): Promise<ClienteResumen[]> {
  if (contexto.rol !== "owner") {
    return [];
  }

  const condiciones = [
    eq(customers.businessId, contexto.negocioId),
    isNull(customers.anonimizadoEn),
  ];

  if (criterio.patronNombre && criterio.patronTelefono) {
    const porNombreOTelefono = or(
      ilike(customers.nombre, criterio.patronNombre),
      ilike(customers.telefono, criterio.patronTelefono),
    );
    if (porNombreOTelefono) {
      condiciones.push(porNombreOTelefono);
    }
  } else if (criterio.patronNombre) {
    condiciones.push(ilike(customers.nombre, criterio.patronNombre));
  } else if (criterio.patronTelefono) {
    condiciones.push(ilike(customers.telefono, criterio.patronTelefono));
  }

  const filas = await db
    .select({
      id: customers.id,
      nombre: customers.nombre,
      telefono: customers.telefono,
      correo: customers.correo,
      totalCitas: count(appointments.id),
    })
    .from(customers)
    .leftJoin(
      appointments,
      and(
        eq(appointments.customerId, customers.id),
        eq(appointments.businessId, customers.businessId),
      ),
    )
    .where(and(...condiciones))
    .groupBy(customers.id)
    .orderBy(asc(customers.nombre), asc(customers.id));

  return filas.map((fila) => ({
    id: fila.id,
    nombre: fila.nombre,
    telefono: fila.telefono ?? "",
    correo: fila.correo,
    totalCitas: Number(fila.totalCitas),
  }));
}

/** Obtiene un cliente del negocio por su id, o `null` si no existe o no es visible. */
export async function obtenerClienteEnBd(
  db: BaseDatos,
  contexto: ContextoClientes,
  clienteId: string,
): Promise<ClienteDetalle | null> {
  if (contexto.rol !== "owner") {
    return null;
  }

  const [fila] = await db
    .select(camposDetalle)
    .from(customers)
    .where(
      and(
        eq(customers.id, clienteId),
        eq(customers.businessId, contexto.negocioId),
      ),
    )
    .limit(1);

  return fila ? mapearCliente(fila) : null;
}

/**
 * Historial de citas de un cliente, de la más reciente a la más antigua.
 * Usa el snapshot guardado en la cita (servicio, duración y precio) y une el
 * profesional asignado dentro del mismo negocio.
 */
export async function listarHistorialClienteEnBd(
  db: BaseDatos,
  contexto: ContextoClientes,
  clienteId: string,
): Promise<CitaHistorial[]> {
  if (contexto.rol !== "owner") {
    return [];
  }

  const filas = await db
    .select({
      id: appointments.id,
      inicio: appointments.inicio,
      fin: appointments.fin,
      estado: appointments.estado,
      servicioNombre: appointments.servicioNombre,
      duracionMin: appointments.duracionMin,
      precioCentavos: appointments.precioCentavos,
      precioFinalCentavos: appointments.precioFinalCentavos,
      origen: appointments.origen,
      profesionalNombre: members.nombre,
    })
    .from(appointments)
    .innerJoin(
      members,
      and(
        eq(members.id, appointments.memberId),
        eq(members.businessId, appointments.businessId),
      ),
    )
    .where(
      and(
        eq(appointments.businessId, contexto.negocioId),
        eq(appointments.customerId, clienteId),
      ),
    )
    .orderBy(desc(appointments.inicio), desc(appointments.id));

  return filas.map((fila) => ({
    id: fila.id,
    inicio: fila.inicio.toISOString(),
    fin: fila.fin.toISOString(),
    estado: fila.estado as CitaHistorial["estado"],
    servicioNombre: fila.servicioNombre,
    duracionMin: fila.duracionMin,
    precioCentavos: fila.precioCentavos,
    precioFinalCentavos: fila.precioFinalCentavos,
    profesionalNombre: fila.profesionalNombre,
    origen: fila.origen === "panel" ? "panel" : "publico",
  }));
}

/**
 * Actualiza solo las notas de un cliente del negocio. Bloquea la fila con
 * `FOR UPDATE` y devuelve el cliente actualizado, o `null` si no existe en el
 * negocio o el usuario no es el dueño.
 */
export async function actualizarNotasClienteEnBd(
  db: BaseDatos,
  contexto: ContextoClientes,
  datos: DatosActualizacionNotas,
): Promise<ClienteDetalle | null> {
  if (contexto.rol !== "owner") {
    return null;
  }

  const condiciones = and(
    eq(customers.id, datos.id),
    eq(customers.businessId, contexto.negocioId),
    isNull(customers.anonimizadoEn),
  );

  const [actual] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(condiciones)
    .limit(1)
    .for("update");

  if (!actual) {
    return null;
  }

  const [actualizado] = await db
    .update(customers)
    .set({ notas: datos.notas })
    .where(condiciones)
    .returning(camposDetalle);

  return actualizado ? mapearCliente(actualizado) : null;
}

export type ResultadoAnonimizacion =
  "ok" | "no_encontrado" | "citas_pendientes";

/** Borra los datos personales del cliente y conserva sus citas sin nombre. */
export async function anonimizarClienteEnBd(
  db: BaseDatos,
  clienteId: string,
): Promise<ResultadoAnonimizacion> {
  const filas = await db.execute(
    sql`select public.anonimizar_cliente(${clienteId}::uuid) as resultado`,
  );
  const [fila] = Array.from(
    filas as unknown as readonly { resultado: ResultadoAnonimizacion }[],
  );
  return fila?.resultado ?? "no_encontrado";
}
