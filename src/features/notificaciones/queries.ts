import { and, desc, eq, isNull } from "drizzle-orm";
import type { ContextoNegocio } from "@/features/negocio/queries";
import { appointments, customers, notifications } from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";
import { formatearFechaHoraBogota } from "@/lib/fechas";

export interface NovedadCita {
  id: string;
  texto: string;
}

const MAX_NOVEDADES = 20;

/** Cambios hechos por clientes que el dueño aún no ha marcado como vistos. */
export async function listarNovedades(
  userId: string,
  contexto: ContextoNegocio,
): Promise<NovedadCita[]> {
  if (contexto.rol !== "owner") {
    return [];
  }
  const filas = await conUsuario(userId, (db) =>
    db
      .select({
        id: notifications.id,
        tipo: notifications.tipo,
        inicio: notifications.inicio,
        inicioAnterior: notifications.inicioAnterior,
        cliente: customers.nombre,
        servicio: appointments.servicioNombre,
      })
      .from(notifications)
      .innerJoin(appointments, eq(appointments.id, notifications.appointmentId))
      .innerJoin(customers, eq(customers.id, appointments.customerId))
      .where(
        and(
          eq(notifications.businessId, contexto.negocioId),
          isNull(notifications.leidaEn),
        ),
      )
      .orderBy(desc(notifications.creadoEn))
      .limit(MAX_NOVEDADES),
  );
  return filas.map((fila) => ({
    id: fila.id,
    texto:
      fila.tipo === "cancelada"
        ? `${fila.cliente} canceló ${fila.servicio} del ${formatearFechaHoraBogota(fila.inicio)}.`
        : `${fila.cliente} movió ${fila.servicio}${fila.inicioAnterior ? ` del ${formatearFechaHoraBogota(fila.inicioAnterior)}` : ""} al ${formatearFechaHoraBogota(fila.inicio)}.`,
  }));
}
