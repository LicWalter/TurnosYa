import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { obtenerConfigSupabasePublica } from "./config";

/**
 * Cliente de Supabase para componentes de servidor, Server Actions y Route
 * Handlers. La sesion se valida siempre con `getUser()` en el servidor.
 */
export async function crearClienteSupabaseServidor() {
  const { url, anonKey } = obtenerConfigSupabasePublica();
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Un Server Component no puede escribir cookies; el proxy refresca
          // la sesion antes de renderizar y la siguiente accion la persiste.
        }
      },
    },
  });
}
