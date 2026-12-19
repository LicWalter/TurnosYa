import { and, asc, desc, eq } from "drizzle-orm";
import type { BaseDatos } from "@/lib/db";
import { services } from "@/lib/db/schema";
import { precioCopACentavos } from "./precio";
import type {
  DatosEstadoServicio,
  DatosServicio,
  DatosServicioEdicion,
} from "./schemas";
import type { Servicio } from "./types";

/**
 * Operaciones de datos de servicios. Siempre reciben una conexión ya abierta
 * como el usuario autenticado (RLS activa) y el negocio derivado de la sesión;
 * nunca aceptan `business_id` desde el cliente.
 */

const camposServicio = {
  id: services.id,
  nombre: services.nombre,
  duracionMin: services.duracionMin,
  precioCentavos: services.precioCentavos,
  activo: services.activo,
  actualizadoEn: services.actualizadoEn,
};

export async function listarServiciosDeNegocio(
  db: BaseDatos,
  negocioId: string,
): Promise<Servicio[]> {
  return db
    .select(camposServicio)
    .from(services)
    .where(eq(services.businessId, negocioId))
    .orderBy(desc(services.activo), asc(services.nombre), asc(services.id));
}

export async function crearServicioEnBd(
  db: BaseDatos,
  negocioId: string,
  datos: DatosServicio,
): Promise<Servicio> {
  const [fila] = await db
    .insert(services)
    .values({
      businessId: negocioId,
      nombre: datos.nombre,
      duracionMin: datos.duracionMin,
      precioCentavos: precioCopACentavos(datos.precioCop),
    })
    .returning(camposServicio);
  if (!fila) {
    throw new Error("La inserción del servicio no devolvió la fila creada.");
  }
  return fila;
}

export async function actualizarServicioEnBd(
  db: BaseDatos,
  negocioId: string,
  datos: DatosServicioEdicion,
): Promise<Servicio | null> {
  const [fila] = await db
    .update(services)
    .set({
      nombre: datos.nombre,
      duracionMin: datos.duracionMin,
      precioCentavos: precioCopACentavos(datos.precioCop),
    })
    .where(and(eq(services.id, datos.id), eq(services.businessId, negocioId)))
    .returning(camposServicio);
  return fila ?? null;
}

export async function cambiarEstadoServicioEnBd(
  db: BaseDatos,
  negocioId: string,
  datos: DatosEstadoServicio,
): Promise<Servicio | null> {
  const [fila] = await db
    .update(services)
    .set({ activo: datos.activo })
    .where(and(eq(services.id, datos.id), eq(services.businessId, negocioId)))
    .returning(camposServicio);
  return fila ?? null;
}
