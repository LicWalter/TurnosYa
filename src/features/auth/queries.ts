import { cache } from "react";
import { redirect } from "next/navigation";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";
import type { UsuarioSesion } from "./types";

/**
 * Usuario autenticado segun Supabase Auth. `getUser()` valida el token contra
 * el servidor de Auth; nunca se confia en `getSession()` para autorizar.
 */
export const obtenerUsuarioActual = cache(
  async (): Promise<UsuarioSesion | null> => {
    const supabase = await crearClienteSupabaseServidor();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return null;
    }

    const email = user.email ?? "";
    const nombreMeta =
      typeof user.user_metadata?.nombre === "string"
        ? user.user_metadata.nombre.trim()
        : "";
    const nombre =
      nombreMeta.length > 0 ? nombreMeta : (email.split("@")[0] ?? "Usuario");

    return { id: user.id, email, nombre };
  },
);

/** Exige sesion valida en paginas y Server Actions protegidas. */
export async function requerirUsuarioActual(): Promise<UsuarioSesion> {
  const usuario = await obtenerUsuarioActual();
  if (!usuario) {
    redirect("/login");
  }
  return usuario;
}
