import { conUsuario } from "@/lib/db/tenant";
import type { ContextoNegocio } from "@/features/negocio/queries";
import { construirCriterioBusquedaClientes } from "./busqueda";
import {
  listarClientesEnBd,
  listarHistorialClienteEnBd,
  obtenerClienteEnBd,
  type ContextoClientes,
} from "./repositorio";
import { esquemaIdCliente } from "./schemas";
import type { ClienteResumen, DetalleCliente } from "./types";

export function contextoClientesDesdeNegocio(
  contexto: ContextoNegocio,
): ContextoClientes {
  return {
    negocioId: contexto.negocioId,
    rol: contexto.rol,
  };
}

/**
 * Lista o busca clientes del negocio de la sesión con RLS activa. Solo el
 * dueño tiene acceso; el `staff` recibe una lista vacía sin consultar datos.
 */
export async function consultarClientes(
  usuarioId: string,
  contexto: ContextoNegocio,
  busqueda: string | undefined,
): Promise<ClienteResumen[]> {
  if (contexto.rol !== "owner") {
    return [];
  }
  const criterio = construirCriterioBusquedaClientes(busqueda);
  return conUsuario(usuarioId, (db) =>
    listarClientesEnBd(db, contextoClientesDesdeNegocio(contexto), criterio),
  );
}

/**
 * Obtiene el detalle y el historial de un cliente del negocio de la sesión.
 * Un id inválido, de otro negocio o solicitado por `staff` devuelve `null`.
 */
export async function consultarDetalleCliente(
  usuarioId: string,
  contexto: ContextoNegocio,
  clienteId: string,
): Promise<DetalleCliente | null> {
  if (contexto.rol !== "owner") {
    return null;
  }
  if (!esquemaIdCliente.safeParse(clienteId).success) {
    return null;
  }
  return conUsuario(usuarioId, async (db) => {
    const contextoClientes = contextoClientesDesdeNegocio(contexto);
    const cliente = await obtenerClienteEnBd(db, contextoClientes, clienteId);
    if (!cliente) {
      return null;
    }
    const historial = await listarHistorialClienteEnBd(
      db,
      contextoClientes,
      clienteId,
    );
    return { cliente, historial };
  });
}
