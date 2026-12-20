import { conUsuario } from "@/lib/db/tenant";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import {
  listarBloqueosDeMiembroEnBd,
  listarTramosDeMiembroEnBd,
  obtenerMiembroHorariosEnBd,
} from "./repositorio";
import type { ResumenHorarios } from "./types";

/**
 * Horarios y bloqueos de un miembro del negocio de la sesión. El dueño ve y
 * puede editar los de cualquier miembro de su negocio; el `staff` solo ve los
 * propios en modo de solo lectura. Devuelve `null` si el miembro no existe en
 * el negocio o no es visible para el rol.
 */
export async function obtenerResumenHorarios(
  miembroId: string,
): Promise<ResumenHorarios | null> {
  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol === "staff" && contexto.miembroId !== miembroId) {
    return null;
  }

  return conUsuario(usuario.id, async (db) => {
    const miembro = await obtenerMiembroHorariosEnBd(
      db,
      contexto.negocioId,
      miembroId,
    );
    if (!miembro) {
      return null;
    }
    const tramos = await listarTramosDeMiembroEnBd(
      db,
      contexto.negocioId,
      miembroId,
    );
    const bloqueos = await listarBloqueosDeMiembroEnBd(
      db,
      contexto.negocioId,
      miembroId,
    );
    return {
      miembro,
      tramos,
      bloqueos,
      puedeEditar: contexto.rol === "owner",
    };
  });
}
