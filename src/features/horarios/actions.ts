"use server";

import { revalidatePath } from "next/cache";
import { leerErrorBd } from "@/lib/db/errores";
import { conUsuario } from "@/lib/db/tenant";
import { fechaHoraLocalBogotaAUtc } from "@/lib/fechas";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import {
  esquemaEliminarBloqueo,
  esquemaEliminarTramo,
  esquemaNuevoBloqueo,
  esquemaNuevoTramo,
} from "./schemas";
import {
  crearBloqueoEnBd,
  crearTramoEnBd,
  eliminarBloqueoEnBd,
  eliminarTramoEnBd,
} from "./repositorio";
import type {
  CampoBloqueo,
  CampoTramo,
  ResultadoBloqueo,
  ResultadoEliminar,
  ResultadoTramo,
} from "./types";

const MENSAJE_SOLO_DUENO =
  "Solo el dueño del negocio puede gestionar los horarios y bloqueos del equipo.";
const MENSAJE_MIEMBRO_NO_ENCONTRADO =
  "No encontramos a ese profesional en tu negocio. Actualiza la página e inténtalo de nuevo.";
const MENSAJE_REGISTRO_NO_ENCONTRADO =
  "No encontramos ese registro en tu negocio. Actualiza la página e inténtalo de nuevo.";
const MENSAJE_SOLAPAMIENTO =
  "Ese tramo se cruza con otro del mismo día. Ajusta las horas para que no se solapen.";

const CAMPOS_TRAMO: readonly CampoTramo[] = [
  "diaSemana",
  "horaInicio",
  "horaFin",
];
const CAMPOS_BLOQUEO: readonly CampoBloqueo[] = [
  "inicioLocal",
  "finLocal",
  "motivo",
];

function primerosErrores<TCampo extends string>(
  errores: Record<string, string[] | undefined>,
  permitidos: readonly TCampo[],
): Partial<Record<TCampo, string>> {
  const resultado: Partial<Record<TCampo, string>> = {};
  for (const [campo, mensajes] of Object.entries(errores)) {
    if (
      (permitidos as readonly string[]).includes(campo) &&
      mensajes &&
      mensajes.length > 0
    ) {
      resultado[campo as TCampo] = mensajes[0];
    }
  }
  return resultado;
}

function revalidarHorarios(miembroId: string): void {
  revalidatePath(`/equipo/${miembroId}/horarios`);
}

function errorAlCrearTramo(error: unknown): ResultadoTramo {
  const datos = leerErrorBd(error);
  if (datos.code === "42501") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }
  if (datos.code === "23P01") {
    return { ok: false, mensaje: MENSAJE_SOLAPAMIENTO };
  }
  if (datos.code === "23514" || datos.code === "22007") {
    return {
      ok: false,
      mensaje:
        "Las horas del tramo no son válidas. Revisa que el inicio sea anterior al fin.",
    };
  }
  if (datos.code === "23503") {
    return { ok: false, mensaje: MENSAJE_MIEMBRO_NO_ENCONTRADO };
  }
  return {
    ok: false,
    mensaje: "No pudimos guardar el tramo. Inténtalo de nuevo.",
  };
}

function errorAlCrearBloqueo(error: unknown): ResultadoBloqueo {
  const datos = leerErrorBd(error);
  if (datos.code === "42501") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }
  if (datos.code === "23514" || datos.code === "22007") {
    return {
      ok: false,
      mensaje:
        "El rango del bloqueo no es válido. Revisa que el fin sea posterior al inicio.",
    };
  }
  if (datos.code === "23503") {
    return { ok: false, mensaje: MENSAJE_MIEMBRO_NO_ENCONTRADO };
  }
  return {
    ok: false,
    mensaje: "No pudimos guardar el bloqueo. Inténtalo de nuevo.",
  };
}

function errorAlEliminar(error: unknown): ResultadoEliminar {
  const datos = leerErrorBd(error);
  if (datos.code === "42501") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }
  return {
    ok: false,
    mensaje: "No pudimos eliminar el registro. Inténtalo de nuevo.",
  };
}

/**
 * Agrega un tramo semanal (día 0-6 y horas locales `HH:MM`) a un miembro del
 * negocio de la sesión. El dueño es el único que escribe; el negocio y el rol
 * salen de la sesión y el miembro se valida contra el negocio en el servidor.
 */
export async function crearTramo(entrada: unknown): Promise<ResultadoTramo> {
  const resultado = esquemaNuevoTramo.safeParse(entrada);
  if (!resultado.success) {
    return {
      ok: false,
      mensaje: "Revisa los campos marcados.",
      campos: primerosErrores(
        resultado.error.flatten().fieldErrors,
        CAMPOS_TRAMO,
      ),
    };
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }

  try {
    const tramo = await conUsuario(usuario.id, (db) =>
      crearTramoEnBd(db, contexto.negocioId, resultado.data),
    );
    if (!tramo) {
      return { ok: false, mensaje: MENSAJE_MIEMBRO_NO_ENCONTRADO };
    }
    revalidarHorarios(resultado.data.miembroId);
    return { ok: true, tramo };
  } catch (error) {
    return errorAlCrearTramo(error);
  }
}

/** Elimina un tramo semanal del negocio de la sesión. */
export async function eliminarTramo(
  entrada: unknown,
): Promise<ResultadoEliminar> {
  const resultado = esquemaEliminarTramo.safeParse(entrada);
  if (!resultado.success) {
    return { ok: false, mensaje: "El tramo de horario no es válido." };
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }

  try {
    const eliminado = await conUsuario(usuario.id, (db) =>
      eliminarTramoEnBd(db, contexto.negocioId, resultado.data.id),
    );
    if (!eliminado) {
      return { ok: false, mensaje: MENSAJE_REGISTRO_NO_ENCONTRADO };
    }
    revalidarHorarios(eliminado.memberId);
    return { ok: true };
  } catch (error) {
    return errorAlEliminar(error);
  }
}

/**
 * Agrega un bloqueo o descanso a un miembro del negocio de la sesión. La
 * interfaz envía fecha y hora locales de Colombia; aquí se convierten de
 * forma explícita (UTC-5) a instantes UTC antes de guardarlos.
 */
export async function crearBloqueo(
  entrada: unknown,
): Promise<ResultadoBloqueo> {
  const resultado = esquemaNuevoBloqueo.safeParse(entrada);
  if (!resultado.success) {
    return {
      ok: false,
      mensaje: "Revisa los campos marcados.",
      campos: primerosErrores(
        resultado.error.flatten().fieldErrors,
        CAMPOS_BLOQUEO,
      ),
    };
  }

  const inicio = fechaHoraLocalBogotaAUtc(resultado.data.inicioLocal);
  const fin = fechaHoraLocalBogotaAUtc(resultado.data.finLocal);
  if (!inicio || !fin || inicio.getTime() >= fin.getTime()) {
    return {
      ok: false,
      mensaje: "Revisa los campos marcados.",
      campos: {
        finLocal: "El fin del bloqueo debe ser posterior al inicio.",
      },
    };
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }

  try {
    const bloqueo = await conUsuario(usuario.id, (db) =>
      crearBloqueoEnBd(db, contexto.negocioId, {
        miembroId: resultado.data.miembroId,
        inicio,
        fin,
        motivo: resultado.data.motivo,
      }),
    );
    if (!bloqueo) {
      return { ok: false, mensaje: MENSAJE_MIEMBRO_NO_ENCONTRADO };
    }
    revalidarHorarios(resultado.data.miembroId);
    return { ok: true, bloqueo };
  } catch (error) {
    return errorAlCrearBloqueo(error);
  }
}

/** Elimina un bloqueo o descanso del negocio de la sesión. */
export async function eliminarBloqueo(
  entrada: unknown,
): Promise<ResultadoEliminar> {
  const resultado = esquemaEliminarBloqueo.safeParse(entrada);
  if (!resultado.success) {
    return { ok: false, mensaje: "El bloqueo no es válido." };
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }

  try {
    const eliminado = await conUsuario(usuario.id, (db) =>
      eliminarBloqueoEnBd(db, contexto.negocioId, resultado.data.id),
    );
    if (!eliminado) {
      return { ok: false, mensaje: MENSAJE_REGISTRO_NO_ENCONTRADO };
    }
    revalidarHorarios(eliminado.memberId);
    return { ok: true };
  } catch (error) {
    return errorAlEliminar(error);
  }
}
