import { NextResponse } from "next/server";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";
import { rutaInternaSegura } from "@/lib/validaciones";

/**
 * Destino de los enlaces de confirmacion de correo y de OAuth. Intercambia el
 * codigo PKCE por una sesion y redirige solo a rutas internas.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const siguiente = rutaInternaSegura(
    url.searchParams.get("next"),
    "/onboarding",
  );

  if (!code) {
    return NextResponse.redirect(
      new URL("/login?error=enlace-invalido", url.origin),
    );
  }

  const supabase = await crearClienteSupabaseServidor();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(
      new URL("/login?error=enlace-invalido", url.origin),
    );
  }

  return NextResponse.redirect(new URL(siguiente, url.origin));
}
