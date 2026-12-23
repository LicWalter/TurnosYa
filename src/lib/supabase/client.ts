import { createBrowserClient } from "@supabase/ssr";
import { obtenerConfigSupabasePublica } from "./config";

/** Cliente de Supabase para componentes de navegador (solo Auth). */
export function crearClienteSupabaseNavegador() {
  const { url, anonKey } = obtenerConfigSupabasePublica();
  return createBrowserClient(url, anonKey);
}
