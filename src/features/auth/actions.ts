"use server";

import { redirect } from "next/navigation";
import type { AuthError } from "@supabase/supabase-js";
import { obtenerUrlApp } from "@/lib/supabase/config";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";
import {
  esquemaInicioSesion,
  esquemaRegistro,
  type EntradaInicioSesion,
  type EntradaRegistro,
} from "@/lib/validaciones";
import type { ResultadoAuth } from "./types";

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

function mensajeDeError(
  error: AuthError,
  contexto: "registro" | "inicio",
): ResultadoAuth {
  const codigo = error.code ?? "";
  const estado = error.status ?? 0;

  if (codigo === "over_request_rate_limit" || estado === 429) {
    return {
      ok: false,
      mensaje: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
    };
  }

  if (contexto === "inicio") {
    if (codigo === "email_not_confirmed") {
      return {
        ok: false,
        mensaje:
          "Debes confirmar tu correo antes de iniciar sesión. Revisa tu bandeja de entrada.",
      };
    }
    return {
      ok: false,
      mensaje: "Correo o contraseña incorrectos.",
    };
  }

  if (codigo === "user_already_exists" || codigo === "email_exists") {
    return {
      ok: false,
      mensaje: "Ese correo ya tiene una cuenta. Inicia sesión.",
    };
  }
  if (codigo === "weak_password") {
    return {
      ok: false,
      mensaje: "La contraseña no cumple los requisitos de seguridad.",
    };
  }
  if (codigo === "email_address_invalid") {
    return { ok: false, mensaje: "Ingresa un correo válido." };
  }

  return {
    ok: false,
    mensaje: "No pudimos completar el registro. Inténtalo de nuevo.",
  };
}

export async function registrarCuenta(
  entrada: EntradaRegistro,
): Promise<ResultadoAuth> {
  const resultado = esquemaRegistro.safeParse(entrada);
  if (!resultado.success) {
    return {
      ok: false,
      mensaje: "Revisa los campos marcados.",
      campos: primerosErrores(resultado.error.flatten().fieldErrors),
    };
  }

  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await supabase.auth.signUp({
    email: resultado.data.email,
    password: resultado.data.password,
    options: {
      data: { nombre: resultado.data.nombre },
      emailRedirectTo: `${obtenerUrlApp()}/auth/callback?next=/onboarding`,
    },
  });

  if (error) {
    return mensajeDeError(error, "registro");
  }

  if (data.session) {
    return { ok: true, redirigirA: "/onboarding" };
  }

  // Con confirmacion de correo activa no hay sesion todavia. El mensaje es
  // deliberadamente generico para no revelar si el correo ya estaba registrado.
  return {
    ok: true,
    mensaje:
      "Revisa tu correo: te enviamos un enlace para confirmar tu cuenta. Después podrás iniciar sesión.",
  };
}

export async function iniciarSesion(
  entrada: EntradaInicioSesion,
): Promise<ResultadoAuth> {
  const resultado = esquemaInicioSesion.safeParse(entrada);
  if (!resultado.success) {
    return {
      ok: false,
      mensaje: "Revisa los campos marcados.",
      campos: primerosErrores(resultado.error.flatten().fieldErrors),
    };
  }

  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: resultado.data.email,
    password: resultado.data.password,
  });

  if (error) {
    return mensajeDeError(error, "inicio");
  }
  if (!data.session || !data.user) {
    return { ok: false, mensaje: "Correo o contraseña incorrectos." };
  }

  return { ok: true };
}

export async function iniciarSesionConGoogle(): Promise<ResultadoAuth> {
  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${obtenerUrlApp()}/auth/callback?next=/onboarding`,
      skipBrowserRedirect: true,
    },
  });

  if (error || !data.url) {
    return {
      ok: false,
      mensaje:
        "No pudimos iniciar sesión con Google. Intenta con tu correo o vuelve a probar.",
    };
  }

  return { ok: true, url: data.url };
}

export async function cerrarSesion(): Promise<void> {
  const supabase = await crearClienteSupabaseServidor();
  await supabase.auth.signOut();
  redirect("/login");
}
