"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { leerErrorBd } from "@/lib/db/errores";
import { conUsuario } from "@/lib/db/tenant";
import { obtenerUrlApp } from "@/lib/supabase/config";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";
import { enviarInvitacionEquipo } from "@/lib/supabase/admin";
import { obtenerUsuarioActual } from "@/features/auth/queries";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import {
  derivarDerechos,
  obtenerDerechos,
} from "@/features/suscripcion/derechos";
import {
  esquemaAceptarInvitacion,
  esquemaActualizacionMiembro,
  esquemaCancelarInvitacion,
  esquemaInvitacion,
} from "./schemas";
import {
  aceptarInvitacionEnBd,
  actualizarMiembroEnBd,
  crearInvitacionPendienteEnBd,
  eliminarInvitacionPendienteEnBd,
} from "./repositorio";
import type {
  CampoAceptacion,
  CampoActualizacion,
  CampoInvitacion,
  ResultadoAceptacion,
  ResultadoActualizacion,
  ResultadoCancelacion,
  ResultadoInvitacion,
} from "./types";

const MENSAJE_SOLO_DUENO =
  "Solo el dueño del negocio puede gestionar el equipo y las invitaciones.";

const CAMPOS_INVITACION: readonly CampoInvitacion[] = ["nombre", "correo"];
const CAMPOS_ACTUALIZACION: readonly CampoActualizacion[] = [
  "nombre",
  "activo",
  "esAtendible",
  "serviceIds",
];
const CAMPOS_ACEPTACION: readonly CampoAceptacion[] = [
  "password",
  "confirmacionPassword",
];

function primerosErrores<TCampo extends string>(
  errores: Record<string, string[] | undefined>,
  permitidos: readonly TCampo[],
): Partial<Record<TCampo, string>> {
  const resultado: Partial<Record<TCampo, string>> = {};
  for (const [campo, mensajes] of Object.entries(errores)) {
    if (
      (permitidos as readonly string[]).includes(campo) &&
      mensajes &&
      mensajes.length > 0
    ) {
      resultado[campo as TCampo] = mensajes[0];
    }
  }
  return resultado;
}

function mensajeDeLimite(
  plan: Parameters<typeof derivarDerechos>[0],
  maximo: number,
  accion: "invitar" | "activar",
): string {
  const etiqueta = derivarDerechos(plan).etiqueta;
  const profesionales =
    maximo === 1 ? "profesional activo" : "profesionales activos";
  const alternativa =
    accion === "invitar"
      ? "Desmarca a alguien como atendible o mejora tu plan para invitar a más personas."
      : "Desactiva o desmarca como atendible a alguien antes de hacerlo.";
  return `Tu plan ${etiqueta} permite hasta ${maximo} ${profesionales}. ${alternativa}`;
}

/**
 * Registra una invitación pendiente para un correo y pide a Supabase Auth que
 * envíe el correo de invitación. El `business_id` y el rol salen de la sesión;
 * nunca se aceptan desde el cliente. Si el envío falla, se revierte la fila
 * pendiente para que el dueño pueda reintentar.
 */
export async function invitarMiembro(
  entrada: unknown,
): Promise<ResultadoInvitacion> {
  const resultado = esquemaInvitacion.safeParse(entrada);
  if (!resultado.success) {
    return {
      ok: false,
      mensaje: "Revisa los campos marcados.",
      campos: primerosErrores(
        resultado.error.flatten().fieldErrors,
        CAMPOS_INVITACION,
      ),
    };
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }

  let creacion;
  try {
    creacion = await conUsuario(usuario.id, async (db) => {
      const derechos = await obtenerDerechos(db, contexto.negocioId);
      return crearInvitacionPendienteEnBd(
        db,
        contexto.negocioId,
        derechos,
        resultado.data,
      );
    });
  } catch (error) {
    const datos = leerErrorBd(error);
    if (datos.code === "42501") {
      return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
    }
    if (datos.code === "23505") {
      return {
        ok: false,
        mensaje:
          "Ese correo ya está en tu equipo o tiene una invitación pendiente.",
      };
    }
    return {
      ok: false,
      mensaje: "No pudimos registrar la invitación. Inténtalo de nuevo.",
    };
  }

  if (creacion.tipo === "limite") {
    return {
      ok: false,
      mensaje: mensajeDeLimite(
        creacion.plan,
        creacion.maxProfesionales,
        "invitar",
      ),
    };
  }
  if (creacion.tipo === "correo_duplicado") {
    return {
      ok: false,
      mensaje:
        "Ese correo ya está en tu equipo o tiene una invitación pendiente.",
    };
  }

  const envio = await enviarInvitacionEquipo({
    correo: resultado.data.correo,
    nombre: resultado.data.nombre,
    redirectTo: `${obtenerUrlApp()}/auth/confirm?next=/aceptar-invitacion`,
  });

  if (!envio.ok) {
    try {
      await conUsuario(usuario.id, (db) =>
        eliminarInvitacionPendienteEnBd(
          db,
          contexto.negocioId,
          creacion.miembro.id,
        ),
      );
    } catch {
      // La invitación sin correo enviado queda pendiente; no se expone el
      // detalle interno al cliente.
    }
    return { ok: false, mensaje: envio.mensaje };
  }

  revalidatePath("/equipo");

  let mensaje =
    "Invitación enviada. La persona debe abrir el enlace del correo para crear su contraseña y aceptar.";
  if (envio.modoPrueba) {
    mensaje =
      "Invitación registrada en modo de prueba. No se envió ningún correo real.";
  } else if (envio.yaExistia) {
    mensaje =
      "Ese correo ya tiene una cuenta. La invitación quedó pendiente y podrá aceptarla al iniciar sesión.";
  }

  return { ok: true, miembro: creacion.miembro, mensaje };
}

/** Cancela (elimina) una invitación que todavía no ha sido aceptada. */
export async function cancelarInvitacion(
  entrada: unknown,
): Promise<ResultadoCancelacion> {
  const resultado = esquemaCancelarInvitacion.safeParse(entrada);
  if (!resultado.success) {
    return { ok: false, mensaje: "La invitación indicada no es válida." };
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }

  try {
    const eliminada = await conUsuario(usuario.id, (db) =>
      eliminarInvitacionPendienteEnBd(
        db,
        contexto.negocioId,
        resultado.data.id,
      ),
    );
    if (!eliminada) {
      return {
        ok: false,
        mensaje:
          "No encontramos esa invitación pendiente. Actualiza la página e inténtalo de nuevo.",
      };
    }
    revalidatePath("/equipo");
    return { ok: true };
  } catch (error) {
    const datos = leerErrorBd(error);
    if (datos.code === "42501") {
      return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
    }
    return {
      ok: false,
      mensaje: "No pudimos cancelar la invitación. Inténtalo de nuevo.",
    };
  }
}

/** Actualiza nombre, estado, opción de atender y servicios de un miembro. */
export async function actualizarMiembro(
  entrada: unknown,
): Promise<ResultadoActualizacion> {
  const resultado = esquemaActualizacionMiembro.safeParse(entrada);
  if (!resultado.success) {
    return {
      ok: false,
      mensaje: "Revisa los campos marcados.",
      campos: primerosErrores(
        resultado.error.flatten().fieldErrors,
        CAMPOS_ACTUALIZACION,
      ),
    };
  }

  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
  }

  try {
    const actualizacion = await conUsuario(usuario.id, async (db) => {
      const derechos = await obtenerDerechos(db, contexto.negocioId);
      return actualizarMiembroEnBd(
        db,
        contexto.negocioId,
        derechos,
        resultado.data,
      );
    });

    if (actualizacion.tipo === "limite") {
      return {
        ok: false,
        mensaje: mensajeDeLimite(
          actualizacion.plan,
          actualizacion.maxProfesionales,
          "activar",
        ),
      };
    }
    if (actualizacion.tipo === "dueno_no_desactivable") {
      return {
        ok: false,
        mensaje: "El dueño del negocio no puede desactivarse a sí mismo.",
      };
    }
    if (actualizacion.tipo === "pendiente") {
      return {
        ok: false,
        mensaje:
          "Las invitaciones pendientes no se pueden editar. Cancélala y envía una nueva si lo necesitas.",
      };
    }
    if (actualizacion.tipo === "servicios_invalidos") {
      return {
        ok: false,
        mensaje:
          "Alguno de los servicios seleccionados ya no pertenece a tu negocio. Actualiza la página e inténtalo de nuevo.",
      };
    }
    if (actualizacion.tipo === "no_encontrado") {
      return {
        ok: false,
        mensaje:
          "No encontramos a ese miembro en tu equipo. Actualiza la página e inténtalo de nuevo.",
      };
    }

    revalidatePath("/equipo");
    return { ok: true, miembro: actualizacion.miembro };
  } catch (error) {
    const datos = leerErrorBd(error);
    if (datos.code === "42501") {
      return { ok: false, mensaje: MENSAJE_SOLO_DUENO };
    }
    if (datos.code === "23514" || datos.code === "23505") {
      return {
        ok: false,
        mensaje:
          "Los datos del miembro no son válidos o entran en conflicto con otro miembro.",
      };
    }
    return {
      ok: false,
      mensaje:
        "No pudimos guardar los cambios del miembro. Inténtalo de nuevo.",
    };
  }
}

/**
 * Acepta una invitación pendiente del correo del usuario autenticado. Primero
 * define la contraseña de la cuenta (para poder iniciar sesión después) y
 * luego la RPC `aceptar_invitacion` valida y vincula la membresía de forma
 * atómica con el límite de profesionales.
 */
export async function aceptarInvitacion(
  entrada: unknown,
): Promise<ResultadoAceptacion> {
  const resultado = esquemaAceptarInvitacion.safeParse(entrada);
  if (!resultado.success) {
    return {
      ok: false,
      mensaje: "Revisa los campos marcados.",
      campos: primerosErrores(
        resultado.error.flatten().fieldErrors,
        CAMPOS_ACEPTACION,
      ),
    };
  }

  const usuario = await obtenerUsuarioActual();
  if (!usuario) {
    redirect("/login?next=/aceptar-invitacion");
  }

  const supabase = await crearClienteSupabaseServidor();
  const { error: errorPassword } = await supabase.auth.updateUser({
    password: resultado.data.password,
  });
  if (errorPassword && errorPassword.code !== "same_password") {
    const codigo = errorPassword.code ?? "";
    const estado = errorPassword.status ?? 0;
    if (codigo === "weak_password") {
      return {
        ok: false,
        mensaje:
          "La contraseña no cumple los requisitos de seguridad. Usa entre 8 y 72 caracteres, con letras y números.",
      };
    }
    if (codigo === "over_request_rate_limit" || estado === 429) {
      return {
        ok: false,
        mensaje:
          "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
      };
    }
    return {
      ok: false,
      mensaje: "No pudimos guardar tu contraseña. Inténtalo de nuevo.",
    };
  }

  try {
    const negocioId = await conUsuario(usuario.id, (db) =>
      aceptarInvitacionEnBd(db, resultado.data.memberId),
    );
    revalidatePath("/equipo");
    return { ok: true, negocioId };
  } catch (error) {
    const datos = leerErrorBd(error);
    if (datos.code === "P0001") {
      switch (datos.message) {
        case "limite_profesionales":
          return {
            ok: false,
            mensaje:
              "El negocio ya alcanzó el límite de profesionales de su plan. Pide al dueño que libere un cupo o cambie de plan.",
          };
        case "ya_tiene_negocio":
          return {
            ok: false,
            mensaje:
              "Tu cuenta ya pertenece a un negocio activo. Por ahora cada cuenta puede estar en un solo negocio.",
          };
        case "ya_pertenece_equipo":
          return {
            ok: false,
            mensaje: "Tu cuenta ya está vinculada a este equipo.",
          };
        case "invitacion_invalida":
          return {
            ok: false,
            mensaje:
              "La invitación ya no es válida. Puede haber sido cancelada o aceptada; pide una nueva al dueño.",
          };
        case "plan_no_disponible":
          return {
            ok: false,
            mensaje:
              "El negocio no tiene un plan activo válido. Pide al dueño que revise su suscripción.",
          };
        default:
          break;
      }
    }
    if (datos.code === "28000") {
      return {
        ok: false,
        mensaje: "Tu sesión expiró. Inicia sesión de nuevo.",
      };
    }
    return {
      ok: false,
      mensaje: "No pudimos aceptar la invitación. Inténtalo de nuevo.",
    };
  }
}
