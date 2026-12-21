"use server";

import { revalidatePath } from "next/cache";
import { conUsuario } from "@/lib/db/tenant";
import { leerErrorBd } from "@/lib/db/errores";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { contextoClientesDesdeNegocio } from "./queries";
import { actualizarNotasClienteEnBd } from "./repositorio";
import { esquemaNotasCliente } from "./schemas";
import type { ResultadoNotasCliente } from "./types";

const MENSAJE_SOLO_DUENO =
  "Solo el dueño del negocio puede ver y editar las notas de sus clientes.";
const MENSAJE_NO_ENCONTRADO =
  "No encontramos ese cliente en tu negocio. Actualiza la página e inténtalo de nuevo.";
const MENSAJE_ERROR_INTERNO =
  "No pudimos guardar las notas. Revisa tu conexión e inténtalo de nuevo.";

/**
 * Guarda las notas privadas de un cliente del negocio de la sesión. Valida la
 * entrada con Zod, exige rol dueño y ejecuta dentro de `conUsuario` (RLS
 * activa). Una cadena vacía borra las notas (`null`).
 */
export async function guardarNotasCliente(
  entrada: unknown,
): Promise<ResultadoNotasCliente> {
  const resultado = esquemaNotasCliente.safeParse(entrada);
  if (!resultado.success) {
    const errores = resultado.error.flatten();
    const notas = errores.fieldErrors.notas?.[0];
    return {
      ok: false,
      codigo: "validacion",
      mensaje: notas ?? "Revisa las notas del cliente.",
      ...(notas ? { campos: { notas } } : {}),
    };
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return {
      ok: false,
      codigo: "sin_permiso",
      mensaje: MENSAJE_SOLO_DUENO,
    };
  }

  const notas = resultado.data.notas.length === 0 ? null : resultado.data.notas;

  try {
    const cliente = await conUsuario(usuario.id, (db) =>
      actualizarNotasClienteEnBd(db, contextoClientesDesdeNegocio(contexto), {
        id: resultado.data.id,
        notas,
      }),
    );
    if (!cliente) {
      return {
        ok: false,
        codigo: "no_encontrado",
        mensaje: MENSAJE_NO_ENCONTRADO,
      };
    }
    revalidatePath("/clientes");
    revalidatePath(`/clientes/${resultado.data.id}`);
    return { ok: true, cliente };
  } catch (error) {
    const datos = leerErrorBd(error);
    if (datos.code === "42501") {
      return {
        ok: false,
        codigo: "sin_permiso",
        mensaje: MENSAJE_SOLO_DUENO,
      };
    }
    return {
      ok: false,
      codigo: "error_interno",
      mensaje: MENSAJE_ERROR_INTERNO,
    };
  }
}
