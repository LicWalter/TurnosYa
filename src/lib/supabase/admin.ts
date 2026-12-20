import { createClient } from "@supabase/supabase-js";
import { obtenerConfigSupabasePublica } from "./config";

/**
 * Administración de Supabase Auth para invitaciones de equipo.
 *
 * Este módulo es exclusivo de servidor: usa `SUPABASE_SERVICE_ROLE_KEY` solo
 * para invitar usuarios de Auth (crear la cuenta y enviar el correo de
 * invitación integrado de Supabase). No se importa desde componentes cliente
 * ni se usa para leer o escribir tablas saltándose RLS.
 *
 * En pruebas y desarrollo se activa `INVITACIONES_MODO_PRUEBA=true` para no
 * llamar a Supabase Auth ni enviar correos reales.
 */

export interface DatosEnvioInvitacion {
  correo: string;
  nombre: string;
  redirectTo: string;
}

export type ResultadoEnvioInvitacion =
  | { ok: true; modoPrueba: boolean; yaExistia: boolean }
  | { ok: false; mensaje: string };

/** Bandera de servidor para registrar invitaciones sin enviar correos reales. */
export function invitacionesEnModoPrueba(): boolean {
  return process.env.INVITACIONES_MODO_PRUEBA === "true";
}

export function crearClienteSupabaseAdmin() {
  if (typeof window !== "undefined") {
    throw new Error(
      "El cliente administrativo de Supabase solo puede usarse en servidor.",
    );
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceRoleKey) {
    throw new Error(
      "Falta SUPABASE_SERVICE_ROLE_KEY para administrar invitaciones de Auth.",
    );
  }

  const { url } = obtenerConfigSupabasePublica();
  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Envía la invitación de Supabase Auth al correo indicado.
 *
 * - En modo de prueba no se llama a Auth ni se envía correo; la app ya creó
 *   la invitación pendiente en `members` y los tests siembran la cuenta.
 * - Si el correo ya tiene cuenta en Auth, Supabase devuelve un error de
 *   usuario existente. La invitación queda pendiente igual: la persona puede
 *   iniciar sesión y aceptarla desde `/aceptar-invitacion`.
 * - Nunca se registran el correo ni secretos en logs.
 */
export async function enviarInvitacionEquipo(
  datos: DatosEnvioInvitacion,
): Promise<ResultadoEnvioInvitacion> {
  if (invitacionesEnModoPrueba()) {
    return { ok: true, modoPrueba: true, yaExistia: false };
  }

  let supabase: ReturnType<typeof crearClienteSupabaseAdmin>;
  try {
    supabase = crearClienteSupabaseAdmin();
  } catch {
    return {
      ok: false,
      mensaje:
        "El envío de invitaciones por correo aún no está configurado. Pide al administrador que lo active o inténtalo más tarde.",
    };
  }

  try {
    const { error } = await supabase.auth.admin.inviteUserByEmail(
      datos.correo,
      {
        data: { nombre: datos.nombre },
        redirectTo: datos.redirectTo,
      },
    );

    if (!error) {
      return { ok: true, modoPrueba: false, yaExistia: false };
    }

    const codigo = error.code ?? "";
    const mensaje = error.message ?? "";
    const yaExiste =
      codigo === "email_exists" ||
      codigo === "user_already_exists" ||
      /already\s+(been\s+)?registered/i.test(mensaje);

    if (yaExiste) {
      return { ok: true, modoPrueba: false, yaExistia: true };
    }

    if (codigo === "over_request_rate_limit" || error.status === 429) {
      return {
        ok: false,
        mensaje:
          "Se alcanzó el límite temporal de envíos de correo. Inténtalo de nuevo en unos minutos.",
      };
    }

    return {
      ok: false,
      mensaje:
        "No pudimos enviar el correo de invitación. Inténtalo de nuevo en unos minutos.",
    };
  } catch {
    return {
      ok: false,
      mensaje:
        "No pudimos enviar el correo de invitación. Revisa tu conexión e inténtalo de nuevo.",
    };
  }
}
