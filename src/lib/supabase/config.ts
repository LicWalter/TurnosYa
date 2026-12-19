/** Variables publicas de Supabase y URL base de la aplicacion. */

export interface ConfigSupabasePublica {
  url: string;
  anonKey: string;
}

export function obtenerConfigSupabasePublica(): ConfigSupabasePublica {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "Falta configurar NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    );
  }
  return { url, anonKey };
}

export function obtenerUrlApp(): string {
  const url = process.env.APP_URL?.trim();
  return (url && url.length > 0 ? url : "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
}
