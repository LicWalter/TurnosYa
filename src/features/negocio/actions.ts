"use server";

import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { leerErrorBd } from "@/lib/db/errores";
import { conUsuario } from "@/lib/db/tenant";
import { obtenerUsuarioActual } from "@/features/auth/queries";
import type { ResultadoCrearNegocio } from "@/features/auth/types";
import { VERSION_POLITICA } from "@/config/legal";
import { consents } from "@/lib/db/schema";
import {
  esquemaAltaNegocio,
  type EntradaAltaNegocio,
} from "@/lib/validaciones";
import { obtenerContextoNegocio } from "./queries";

function primerosErrores(
  errores: Record<string, string[] | undefined>,
): Record<string, string> {
  const resultado: Record<string, string> = {};
  for (const [campo, mensajes] of Object.entries(errores)) {
    if (mensajes && mensajes.length > 0) {
      resultado[campo] = mensajes[0];
    }
  }
  return resultado;
}

/**
 * Crea negocio + miembro dueño + suscripcion Gratis en una sola transaccion
 * mediante la RPC `crear_negocio_inicial`. El id del usuario sale de la sesion
 * verificada, nunca del formulario.
 */
export async function crearNegocio(
  entrada: EntradaAltaNegocio,
): Promise<ResultadoCrearNegocio> {
  const resultado = esquemaAltaNegocio.safeParse(entrada);
  if (!resultado.success) {
    return {
      ok: false,
      mensaje: "Revisa los campos marcados.",
      campos: primerosErrores(resultado.error.flatten().fieldErrors),
    };
  }

  const usuario = await obtenerUsuarioActual();
  if (!usuario) {
    redirect("/login");
  }

  const contextoExistente = await obtenerContextoNegocio(usuario.id);
  if (contextoExistente) {
    redirect("/agenda");
  }

  try {
    const negocioId = await conUsuario(usuario.id, async (db) => {
      const filas = await db.execute(
        sql`select public.crear_negocio_inicial(${resultado.data.nombre}, ${resultado.data.slug}) as id`,
      );
      const lista = Array.from(filas as unknown as readonly { id: string }[]);
      const id = lista[0]?.id;
      if (!id) {
        throw new Error("La RPC no devolvio el negocio creado.");
      }
      await db.insert(consents).values({
        businessId: id,
        userId: usuario.id,
        tipo: "terminos",
        version: VERSION_POLITICA,
        origen: "onboarding",
      });
      return id;
    });

    return { ok: true, negocioId };
  } catch (error) {
    const datos = leerErrorBd(error);

    if (datos.code === "P0001" && datos.message === "slug_en_uso") {
      const mensaje = "Ese enlace ya está en uso. Elige otro.";
      return { ok: false, mensaje, campos: { slug: mensaje } };
    }
    if (datos.code === "P0001" && datos.message === "ya_tiene_negocio") {
      redirect("/agenda");
    }
    if (datos.code === "22023") {
      const campo = datos.message === "nombre_invalido" ? "nombre" : "slug";
      const mensaje =
        campo === "nombre"
          ? "El nombre debe tener entre 2 y 80 caracteres."
          : "El enlace no es válido.";
      return { ok: false, mensaje, campos: { [campo]: mensaje } };
    }
    if (datos.code === "28000") {
      return {
        ok: false,
        mensaje: "Tu sesión expiró. Inicia sesión de nuevo.",
      };
    }

    return {
      ok: false,
      mensaje: "No pudimos crear el negocio. Inténtalo de nuevo.",
    };
  }
}
