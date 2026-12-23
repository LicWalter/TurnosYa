import { and, count, eq, gte, lt, ne } from "drizzle-orm";
import type { DerechosPlan } from "@/config/planes";
import type { SesionConNegocio } from "@/features/negocio/queries";
import { appointments, members } from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";
import { rangoMesBogota } from "@/lib/fechas";
import {
  calcularPlanEfectivo,
  contarProfesionales,
  derivarDerechos,
  obtenerSuscripcion,
  type SuscripcionVigente,
} from "./derechos";

export interface UsoPlan {
  suscripcion: SuscripcionVigente;
  derechos: DerechosPlan;
  profesionales: number;
  citasMes: number;
}

/** Plan vigente y consumo del mes. Solo para el dueño (RLS de `subscriptions`). */
export async function obtenerUsoPlan(
  { usuario, contexto }: SesionConNegocio,
  ahora: Date = new Date(),
): Promise<UsoPlan> {
  const mes = rangoMesBogota(ahora);
  return conUsuario(usuario.id, async (db) => {
    const suscripcion = await obtenerSuscripcion(db, contexto.negocioId);
    const miembros = await db
      .select({
        userId: members.userId,
        activo: members.activo,
        esAtendible: members.esAtendible,
      })
      .from(members)
      .where(eq(members.businessId, contexto.negocioId));
    // Mismo conteo que el cupo de `crear_reserva_publica`.
    const [citas] = await db
      .select({ total: count() })
      .from(appointments)
      .where(
        and(
          eq(appointments.businessId, contexto.negocioId),
          ne(appointments.estado, "cancelada"),
          gte(appointments.creadoEn, mes.inicio),
          lt(appointments.creadoEn, mes.fin),
        ),
      );
    return {
      suscripcion,
      derechos: derivarDerechos(calcularPlanEfectivo(suscripcion, ahora)),
      profesionales: contarProfesionales(miembros),
      citasMes: citas?.total ?? 0,
    };
  });
}
