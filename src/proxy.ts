import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { obtenerConfigSupabasePublica } from "@/lib/supabase/config";

const RUTAS_PROTEGIDAS = [
  "/onboarding",
  "/agenda",
  "/clientes",
  "/servicios",
  "/equipo",
  "/reportes",
  "/ajustes",
  "/cuenta",
] as const;

function esRutaProtegida(pathname: string): boolean {
  return RUTAS_PROTEGIDAS.some(
    (ruta) => pathname === ruta || pathname.startsWith(`${ruta}/`),
  );
}

function esRutaDeAcceso(pathname: string): boolean {
  return pathname === "/login" || pathname === "/registro";
}

/**
 * Proxy de Next.js 16 (equivalente a middleware): refresca la sesion de
 * Supabase y redirige lo basico. Los permisos y la membresia se verifican
 * siempre en servidor dentro de cada pagina protegida.
 */
export async function proxy(request: NextRequest) {
  const { url, anonKey } = obtenerConfigSupabasePublica();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname, search } = request.nextUrl;

  if (!user && esRutaProtegida(pathname)) {
    const destino = request.nextUrl.clone();
    destino.pathname = "/login";
    destino.search = `?next=${encodeURIComponent(`${pathname}${search}`)}`;
    const redireccion = NextResponse.redirect(destino);
    for (const cookie of response.cookies.getAll()) {
      redireccion.cookies.set(cookie);
    }
    return redireccion;
  }

  if (user && esRutaDeAcceso(pathname)) {
    const destino = request.nextUrl.clone();
    destino.pathname = "/agenda";
    destino.search = "";
    const redireccion = NextResponse.redirect(destino);
    for (const cookie of response.cookies.getAll()) {
      redireccion.cookies.set(cookie);
    }
    return redireccion;
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|offline$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
