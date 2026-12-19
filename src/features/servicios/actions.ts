"use server";

import { revalidatePath } from "next/cache";
import { conUsuario } from "@/lib/db/tenant";
import { leerErrorBd } from "@/lib/db/errores";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import {
  esquemaEstadoServicio,
  esquemaServicio,
  esquemaServicioEdicion,
} from "./schemas";
import {
  actualizarServicioEnBd,
  cambiarEstadoServicioEnBd,
  crearServicioEnBd,
} from "./repositorio";
import type { CampoServicio, ResultadoServicio } from "./types";

const CAMPOS_SERVICIO: readonly CampoServicio[] = [
  "nombre",
  "duracionMin",
  "precioCop",
];

function esCampoServicio(campo: string): campo is CampoServicio {
  return (CAMPOS_SERVICIO as readonly string[]).includes(campo);
}

function primerosErrores(
  errores: Record<string, string[] | undefined>,
): Partial<Record<CampoServicio, string>> {
  const resultado: Partial<Record<CampoServicio, string>> = {};
  for (const [campo, mensajes] of Object.entries(errores)) {
    if (esCampoServicio(campo) && mensajes && mensajes.length > 0) {
      resultado[campo] = mensajes[0];
    }
  }
  return resultado;
}

function errorDeValidacion(
  mensaje: string,
  campos: Partial<Record<CampoServicio, string>>,
): ResultadoServicio {
  return { ok: false, mensaje, campos };
}

function errorDeBaseDeDatos(error: unknown): ResultadoServicio {
  const datos = leerErrorBd(error);
  if (datos.code === "42501") {
    return {
      ok: false,
      mensaje: "No tienes permiso para cambiar los servicios de este negocio.",
    };
  }
  if (datos.code === "23514" || datos.code === "23502") {
    return {
      ok: false,
      mensaje:
        "Los datos del servicio no son válidos. Revisa la duración y el precio.",
    };
  }
  return {
    ok: false,
    mensaje: "No pudimos guardar el servicio. Inténtalo de nuevo.",
  };
}

const MENSAJE_SOLO_DUENO =
  "Solo el dueño del negocio puede crear, editar o cambiar el estado de los servicios.";

/**
 * Crea un servicio en el negocio de la sesión. El `business_id` sale de la
 * membresía activa, nunca del cliente; además RLS exige rol dueño.
 */
export async function crearServicio(
  entrada: unknown,
): Promise<ResultadoServicio> {
  const resultado = esquemaServicio.safeParse(entrada);
  if (!resultado.success) {
    return errorDeValidacion(
      "Revisa los campos marcados.",
      primerosErrores(resultado.error.flatten().fieldErrors),
    );
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }

  try {
    const servicio = await conUsuario(usuario.id, (db) =>
      crearServicioEnBd(db, contexto.negocioId, resultado.data),
    );
    revalidatePath("/servicios");
    return { ok: true, servicio };
  } catch (error) {
    return errorDeBaseDeDatos(error);
  }
}

/**
 * Actualiza nombre, duración y precio de un servicio propio. El id se valida
 * como UUID y la consulta incluye el negocio de la sesión; RLS impide tocar
 * servicios de otro negocio o a un staff.
 */
export async function actualizarServicio(
  entrada: unknown,
): Promise<ResultadoServicio> {
  const resultado = esquemaServicioEdicion.safeParse(entrada);
  if (!resultado.success) {
    return errorDeValidacion(
      "Revisa los campos marcados.",
      primerosErrores(resultado.error.flatten().fieldErrors),
    );
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }

  try {
    const servicio = await conUsuario(usuario.id, (db) =>
      actualizarServicioEnBd(db, contexto.negocioId, resultado.data),
    );
    if (!servicio) {
      return {
        ok: false,
        mensaje:
          "No encontramos ese servicio en tu negocio. Actualiza la página e inténtalo de nuevo.",
      };
    }
    revalidatePath("/servicios");
    return { ok: true, servicio };
  } catch (error) {
    return errorDeBaseDeDatos(error);
  }
}

/**
 * Activa o desactiva un servicio. Los servicios no se borran: se desactivan
 * para conservar el historial de citas que los referencian.
 */
export async function cambiarEstadoServicio(
  entrada: unknown,
): Promise<ResultadoServicio> {
  const resultado = esquemaEstadoServicio.safeParse(entrada);
  if (!resultado.success) {
    return {
      ok: false,
      mensaje: "El servicio indicado no es válido.",
    };
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }

  try {
    const servicio = await conUsuario(usuario.id, (db) =>
      cambiarEstadoServicioEnBd(db, contexto.negocioId, resultado.data),
    );
    if (!servicio) {
      return {
        ok: false,
        mensaje:
          "No encontramos ese servicio en tu negocio. Actualiza la página e inténtalo de nuevo.",
      };
    }
    revalidatePath("/servicios");
    return { ok: true, servicio };
  } catch (error) {
    return errorDeBaseDeDatos(error);
  }
}
