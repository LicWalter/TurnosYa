import { NextResponse } from "next/server";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";
import { rutaInternaSegura } from "@/lib/validaciones";

type TipoOtp =
  "signup" | "invite" | "magiclink" | "recovery" | "email_change" | "email";

const TIPOS_OTP: readonly TipoOtp[] = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
];

function esTipoOtp(valor: string | null): valor is TipoOtp {
  return valor !== null && (TIPOS_OTP as readonly string[]).includes(valor);
}

function redirigirEnlaceInvalido(origin: string): NextResponse {
  return NextResponse.redirect(new URL("/login?error=enlace-invalido", origin));
}

/**
 * Destino de los enlaces de correo de Supabase Auth.
 *
 * Acepta dos formatos:
 * - `token_hash` + `type`: lo usa la plantilla de invitación (personalizada)
 *   con `{{ .TokenHash }}`. `verifyOtp` valida el token en servidor y deja la
 *   sesión en cookies; luego redirige a una ruta interna (`next`).
 * - `code`: flujo PKCE (registro u OAuth) que se canjea por sesión.
 *
 * Ante cualquier fallo se redirige a /login con un aviso genérico; nunca se
 * exponen tokens ni mensajes internos de Auth.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const tipo = url.searchParams.get("type");
  const code = url.searchParams.get("code");
  const destinoPorDefecto =
    tipo === "invite" ? "/aceptar-invitacion" : "/onboarding";
  const siguiente = rutaInternaSegura(
    url.searchParams.get("next"),
    destinoPorDefecto,
  );

  const supabase = await crearClienteSupabaseServidor();

  if (tokenHash && esTipoOtp(tipo)) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: tipo,
    });
    if (error) {
      return redirigirEnlaceInvalido(url.origin);
    }
    return NextResponse.redirect(new URL(siguiente, url.origin));
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return redirigirEnlaceInvalido(url.origin);
    }
    return NextResponse.redirect(new URL(siguiente, url.origin));
  }

  // Sin `token_hash` ni `code`: puede ser un enlace de invitación con los
  // tokens en el fragmento (`#access_token=...`), que el servidor no ve. Se
  // redirige al destino interno para que el cliente canjee la sesión (por
  // ejemplo /aceptar-invitacion). El navegador conserva el fragmento al
  // redirigir a una URL sin fragmento.
  return NextResponse.redirect(new URL(siguiente, url.origin));
}
