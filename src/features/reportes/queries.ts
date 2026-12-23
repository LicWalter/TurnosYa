import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import type { SesionConNegocio } from "@/features/negocio/queries";
import { obtenerDerechos } from "@/features/suscripcion/derechos";
import { appointments, customers } from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";
import {
  agregarReporte,
  rangoDePeriodo,
  type Periodo,
  type RangoReporte,
  type Reporte,
} from "./agregaciones";

export type ResultadoReporte =
  | { tipo: "ok"; rango: RangoReporte; reporte: Reporte }
  | { tipo: "sin_permiso" }
  | { tipo: "plan" };

/** Reporte del negocio. Exige dueño y plan Pro vigente en el servidor. */
export async function obtenerReporte(
  { usuario, contexto }: SesionConNegocio,
  periodo: Periodo,
  ahora: Date = new Date(),
): Promise<ResultadoReporte> {
  if (contexto.rol !== "owner") {
    return { tipo: "sin_permiso" };
  }
  const rango = rangoDePeriodo(periodo, ahora);
  return conUsuario(usuario.id, async (db) => {
    const derechos = await obtenerDerechos(db, contexto.negocioId, ahora);
    if (!derechos.reportesCompletos) {
      return { tipo: "plan" };
    }
    const citas = await db
      .select({
        inicio: appointments.inicio,
        estado: appointments.estado,
        precioFinalCentavos: appointments.precioFinalCentavos,
        servicioId: appointments.serviceId,
        servicioNombre: appointments.servicioNombre,
        clienteId: appointments.customerId,
        clienteNombre: customers.nombre,
      })
      .from(appointments)
      .innerJoin(
        customers,
        and(
          eq(customers.id, appointments.customerId),
          eq(customers.businessId, appointments.businessId),
        ),
      )
      .where(
        and(
          eq(appointments.businessId, contexto.negocioId),
          inArray(appointments.estado, ["atendida", "no_asistio"]),
          gte(appointments.inicio, rango.inicio),
          lt(appointments.inicio, rango.fin),
        ),
      )
      .orderBy(asc(appointments.inicio));
    return { tipo: "ok", rango, reporte: agregarReporte(citas, rango) };
  });
}
