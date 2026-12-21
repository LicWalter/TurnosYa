import { conUsuario } from "@/lib/db/tenant";
import type { ContextoNegocio } from "@/features/negocio/queries";
import { calcularRangoAgenda } from "./fechas";
import {
  listarCitasDeNegocioEnRango,
  type ContextoAgenda,
} from "./repositorio";
import type { RespuestaAgenda, VistaAgenda } from "./types";

export function contextoAgendaDesdeNegocio(
  contexto: ContextoNegocio,
): ContextoAgenda {
  return {
    negocioId: contexto.negocioId,
    rol: contexto.rol,
    miembroId: contexto.miembroId,
  };
}

/**
 * Consulta las citas de la agenda para la fecha y vista indicadas usando el
 * rol `authenticated` con RLS activa. El rango se calcula en hora local de
 * Bogota y se envia a la base como instantes UTC.
 */
export async function consultarAgenda(
  usuarioId: string,
  contexto: ContextoNegocio,
  fecha: string,
  vista: VistaAgenda,
): Promise<RespuestaAgenda> {
  const rango = calcularRangoAgenda(fecha, vista);
  if (!rango) {
    throw new Error("La fecha de la agenda no es valida.");
  }
  const citas = await conUsuario(usuarioId, (db) =>
    listarCitasDeNegocioEnRango(
      db,
      contextoAgendaDesdeNegocio(contexto),
      new Date(rango.inicio),
      new Date(rango.fin),
    ),
  );
  return { ...rango, citas };
}
