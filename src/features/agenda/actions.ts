"use server";

import { revalidatePath } from "next/cache";
import { leerErrorBd } from "@/lib/db/errores";
import { conUsuario } from "@/lib/db/tenant";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { esquemaCambioEstadoCita } from "./schemas";
import { cambiarEstadoCitaEnBd } from "./repositorio";
import { contextoAgendaDesdeNegocio } from "./queries";
import type { CodigoErrorCambioEstado, ResultadoCambioEstado } from "./types";

const MENSAJE_TRANSICION_INVALIDA =
  "Esa cita ya fue cerrada o el cambio de estado no es válido. Actualiza la agenda e inténtalo de nuevo.";
const MENSAJE_NO_ENCONTRADA =
  "No encontramos esa cita en tu agenda. Actualiza la página e inténtalo de nuevo.";
const MENSAJE_SIN_PERMISO =
  "No tienes permiso para cambiar esta cita. Si el problema continúa, avisa al dueño del negocio.";
const MENSAJE_ERROR_INTERNO =
  "No pudimos guardar el cambio. Revisa tu conexión e inténtalo de nuevo.";

function errorCambio(
  codigo: CodigoErrorCambioEstado,
  mensaje: string,
  campos?: Partial<Record<"precioFinalCop", string>>,
): ResultadoCambioEstado {
  return { ok: false, codigo, mensaje, ...(campos ? { campos } : {}) };
}

function errorDeBaseDeDatos(error: unknown): ResultadoCambioEstado {
  const datos = leerErrorBd(error);
  if (datos.code === "42501") {
    return errorCambio("sin_permiso", MENSAJE_SIN_PERMISO);
  }
  if (datos.code === "23514") {
    return errorCambio("transicion_invalida", MENSAJE_TRANSICION_INVALIDA);
  }
  return errorCambio("error_interno", MENSAJE_ERROR_INTERNO);
}

/**
 * Cambia el estado de una cita de la agenda (atendida, no_asistio o
 * cancelada) y opcionalmente ajusta el precio final al atenderla. El negocio y
 * el rol salen de la sesion; RLS limita al staff a sus propias citas. Las
 * transiciones invalidas se rechazan aqui y tambien en la base de datos.
 */
export async function cambiarEstadoCita(
  entrada: unknown,
): Promise<ResultadoCambioEstado> {
  const resultado = esquemaCambioEstadoCita.safeParse(entrada);
  if (!resultado.success) {
    const errores = resultado.error.flatten();
    const precio = errores.fieldErrors.precioFinalCop?.[0];
    const mensaje =
      precio ?? errores.formErrors[0] ?? "Revisa los datos de la cita.";
    return errorCambio(
      "validacion",
      mensaje,
      precio ? { precioFinalCop: precio } : undefined,
    );
  }

  const { usuario, contexto } = await requerirContextoNegocio();

  try {
    const respuesta = await conUsuario(usuario.id, (db) =>
      cambiarEstadoCitaEnBd(
        db,
        contextoAgendaDesdeNegocio(contexto),
        resultado.data,
      ),
    );
    if (!respuesta.ok) {
      if (respuesta.motivo === "transicion_invalida") {
        return errorCambio("transicion_invalida", MENSAJE_TRANSICION_INVALIDA);
      }
      return errorCambio("no_encontrada", MENSAJE_NO_ENCONTRADA);
    }
    revalidatePath("/agenda");
    return { ok: true, cita: respuesta.cita };
  } catch (error) {
    return errorDeBaseDeDatos(error);
  }
}
