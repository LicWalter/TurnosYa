import { desc, eq } from "drizzle-orm";
import type { SesionConNegocio } from "@/features/negocio/queries";
import { subscriptionPayments, subscriptions } from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";

export interface PagoReciente {
  id: string;
  plan: string;
  montoCentavos: number;
  estado: string;
  creadoEn: Date;
}

export interface EstadoPagos {
  tieneTarjeta: boolean;
  pruebaDisponible: boolean;
  planSiguiente: string | null;
  pagos: PagoReciente[];
}

/** Solo el dueño (RLS de `subscriptions` y `subscription_payments`). */
export async function obtenerEstadoPagos({
  usuario,
  contexto,
}: SesionConNegocio): Promise<EstadoPagos> {
  return conUsuario(usuario.id, async (db) => {
    const [suscripcion] = await db
      .select({
        plan: subscriptions.plan,
        fuente: subscriptions.idPasarela,
        pruebaUsadaEn: subscriptions.pruebaUsadaEn,
        planSiguiente: subscriptions.planSiguiente,
      })
      .from(subscriptions)
      .where(eq(subscriptions.businessId, contexto.negocioId));
    const pagos = await db
      .select({
        id: subscriptionPayments.id,
        plan: subscriptionPayments.plan,
        montoCentavos: subscriptionPayments.montoCentavos,
        estado: subscriptionPayments.estado,
        creadoEn: subscriptionPayments.creadoEn,
      })
      .from(subscriptionPayments)
      .where(eq(subscriptionPayments.businessId, contexto.negocioId))
      .orderBy(desc(subscriptionPayments.creadoEn))
      .limit(12);
    return {
      tieneTarjeta: Boolean(suscripcion?.fuente),
      pruebaDisponible:
        suscripcion?.plan === "gratis" && !suscripcion.pruebaUsadaEn,
      planSiguiente: suscripcion?.planSiguiente ?? null,
      pagos,
    };
  });
}
