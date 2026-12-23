import { conUsuario } from "@/lib/db/tenant";
import { requerirUsuarioActual } from "@/features/auth/queries";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import {
  contarProfesionales,
  obtenerDerechos,
} from "@/features/suscripcion/derechos";
import {
  listarInvitacionesPendientesEnBd,
  listarMiembrosDeNegocio,
  listarServiciosParaEquipo,
  obtenerMiembroPropioEnBd,
} from "./repositorio";
import type {
  InvitacionPendiente,
  PerfilEquipoStaff,
  ResumenEquipo,
} from "./types";

/**
 * Datos del equipo del negocio de la sesión para el dueño. El staff no puede
 * usar esta lectura: la gestión de equipo es solo del dueño (además la RLS de
 * `members` solo le permitiría ver su propia fila).
 */
export async function obtenerResumenEquipo(): Promise<ResumenEquipo> {
  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    throw new Error("Solo el dueño del negocio puede consultar el equipo.");
  }

  return conUsuario(usuario.id, async (db) => {
    const [miembros, servicios, derechos] = [
      await listarMiembrosDeNegocio(db, contexto.negocioId),
      await listarServiciosParaEquipo(db, contexto.negocioId),
      await obtenerDerechos(db, contexto.negocioId),
    ];
    return {
      miembros,
      servicios,
      derechos,
      profesionalesActivos: contarProfesionales(miembros),
    };
  });
}

/**
 * Perfil propio del profesional (`staff`) para /equipo en modo solo lectura:
 * su membresía y los servicios que tiene asignados. La RLS solo le permite
 * ver su fila y sus asignaciones.
 */
export async function obtenerPerfilEquipoStaff(): Promise<PerfilEquipoStaff> {
  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "staff") {
    throw new Error("Solo el personal puede consultar su perfil de equipo.");
  }

  return conUsuario(usuario.id, async (db) => {
    const miembro = await obtenerMiembroPropioEnBd(
      db,
      contexto.negocioId,
      usuario.id,
    );
    if (!miembro) {
      throw new Error("No se encontró tu membresía activa en el equipo.");
    }
    const servicios = await listarServiciosParaEquipo(db, contexto.negocioId);
    const asignados = new Set(miembro.servicioIds);
    return {
      miembro,
      serviciosAsignados: servicios.filter((servicio) =>
        asignados.has(servicio.id),
      ),
    };
  });
}

/** Invitaciones pendientes dirigidas al correo de la cuenta autenticada. */
export async function listarInvitacionesPendientes(): Promise<
  InvitacionPendiente[]
> {
  const usuario = await requerirUsuarioActual();
  return conUsuario(usuario.id, (db) => listarInvitacionesPendientesEnBd(db));
}
