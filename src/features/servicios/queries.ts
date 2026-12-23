import { conUsuario } from "@/lib/db/tenant";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { listarServiciosDeNegocio } from "./repositorio";
import type { Servicio } from "./types";

/**
 * Lista los servicios del negocio de la sesión con el rol `authenticated` y
 * RLS activa. El dueño ve todos; el staff ve los servicios de su negocio en
 * modo de solo lectura.
 */
export async function listarServicios(): Promise<Servicio[]> {
  const { usuario, contexto } = await requerirContextoNegocio();
  return conUsuario(usuario.id, (db) =>
    listarServiciosDeNegocio(db, contexto.negocioId),
  );
}
