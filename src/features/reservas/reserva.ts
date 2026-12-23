import { registrarFallo } from "@/lib/observabilidad/servidor";
import { sql } from "drizzle-orm";
import { conAnonimo } from "@/lib/db/tenant";
import { normalizarTelefonoColombiano } from "@/lib/telefono";
import { esSlugPublicoValido } from "./publico";
import {
  normalizarTokenConfirmacion,
  type CrearReservaSolicitud,
} from "./schemas";
import type {
  CitaPublicaPorToken,
  CitaPublicaReservada,
  CodigoErrorReserva,
  ErrorReservaPublica,
  ResultadoCrearReserva,
} from "./types";

interface DetalleErrorReserva {
  estadoHttp: number;
  mensaje: string;
}

/**
 * Traducción de códigos de dominio de la RPC a respuestas HTTP claras para el
 * cliente. No se filtra ningún detalle interno de la base de datos.
 */
export const ERRORES_RESERVA: Record<CodigoErrorReserva, DetalleErrorReserva> =
  {
    negocio_no_encontrado: {
      estadoHttp: 404,
      mensaje: "No encontramos este negocio.",
    },
    datos_invalidos: {
      estadoHttp: 400,
      mensaje: "Revisa los datos de la reserva e inténtalo de nuevo.",
    },
    consentimiento_requerido: {
      estadoHttp: 400,
      mensaje:
        "Debes autorizar el uso de tus datos personales para confirmar la cita.",
    },
    telefono_invalido: {
      estadoHttp: 400,
      mensaje: "Escribe un número de teléfono colombiano válido de 10 dígitos.",
    },
    servicio_no_disponible: {
      estadoHttp: 404,
      mensaje: "Ese servicio ya no está disponible. Vuelve a elegir uno.",
    },
    profesional_no_disponible: {
      estadoHttp: 409,
      mensaje:
        "Ese profesional ya no está disponible. Elige otro o intenta con «Cualquiera».",
    },
    horario_no_disponible: {
      estadoHttp: 409,
      mensaje: "Ese horario ya no está disponible. Elige otra hora.",
    },
    conflicto_horario: {
      estadoHttp: 409,
      mensaje: "Ese horario acaba de ocuparse. Elige otra hora para tu cita.",
    },
    cupo_plan: {
      estadoHttp: 409,
      mensaje:
        "El negocio alcanzó su límite de 30 citas este mes. Escríbele para agendar más adelante.",
    },
    plan_no_disponible: {
      estadoHttp: 409,
      mensaje: "No pudimos validar el plan del negocio. Intenta más tarde.",
    },
    demasiados_intentos: {
      estadoHttp: 429,
      mensaje:
        "Hiciste demasiados intentos seguidos. Espera unos minutos y vuelve a intentar.",
    },
    error_interno: {
      estadoHttp: 500,
      mensaje:
        "No pudimos confirmar tu cita. Intenta de nuevo en unos segundos.",
    },
  };

interface RespuestaRpcReserva {
  ok?: boolean;
  codigo?: string;
  reintentarEnSegundos?: number;
  repetida?: boolean;
  cita?: CitaPublicaReservada;
  tokenConfirmacion?: string;
  expiraEn?: string;
}

function errorReserva(
  codigo: ErrorReservaPublica["codigo"],
  reintentarEnSegundos?: number,
): ErrorReservaPublica {
  const detalle =
    codigo === "solicitud_invalida"
      ? {
          estadoHttp: 400,
          mensaje: "Revisa los datos de la reserva e inténtalo de nuevo.",
        }
      : ERRORES_RESERVA[codigo];
  return {
    ok: false,
    codigo,
    estadoHttp: detalle.estadoHttp,
    mensaje: detalle.mensaje,
    ...(reintentarEnSegundos && reintentarEnSegundos > 0
      ? { reintentarEnSegundos }
      : {}),
  };
}

function esRespuestaValida(
  datos: RespuestaRpcReserva | null,
): datos is RespuestaRpcReserva & {
  ok: true;
  repetida: boolean;
  cita: CitaPublicaReservada;
  tokenConfirmacion: string;
  expiraEn: string;
} {
  return (
    datos !== null &&
    datos.ok === true &&
    typeof datos.repetida === "boolean" &&
    typeof datos.tokenConfirmacion === "string" &&
    typeof datos.expiraEn === "string" &&
    datos.cita !== undefined &&
    typeof datos.cita.inicio === "string" &&
    typeof datos.cita.fin === "string" &&
    typeof datos.cita.servicio === "string" &&
    typeof datos.cita.profesional === "string"
  );
}

function filaDatos<T>(filas: unknown): T | null {
  const primera = Array.from(
    filas as unknown as readonly { datos: T | null }[],
  )[0];
  return primera?.datos ?? null;
}

/**
 * Invoca la RPC transaccional `crear_reserva_publica` como `anon`. El cliente
 * nunca decide el `business_id`, el precio, el profesional final ni el cupo:
 * todo se valida en la base de datos dentro de una sola transacción.
 */
export async function crearReservaPublica(
  slug: string,
  solicitud: CrearReservaSolicitud,
  claveLimite: string,
): Promise<ResultadoCrearReserva> {
  if (!esSlugPublicoValido(slug)) {
    return errorReserva("negocio_no_encontrado");
  }

  const telefono = normalizarTelefonoColombiano(solicitud.cliente.telefono);
  if (!telefono) {
    return errorReserva("telefono_invalido");
  }
  const correo =
    solicitud.cliente.correo.trim().length > 0
      ? solicitud.cliente.correo.trim().toLowerCase()
      : null;

  try {
    const datos = await conAnonimo(async (db) => {
      const filas = await db.execute(
        sql`select public.crear_reserva_publica(
          ${slug}::text,
          ${solicitud.servicioId}::uuid,
          ${solicitud.miembroId ?? null}::uuid,
          ${solicitud.inicio}::timestamptz,
          ${solicitud.cliente.nombre.trim()}::text,
          ${telefono}::text,
          ${correo}::text,
          ${solicitud.cliente.autorizaDatos}::boolean,
          ${solicitud.cliente.autorizaWhatsapp}::boolean,
          ${solicitud.idempotencia.trim()}::text,
          ${claveLimite}::text
        ) as datos`,
      );
      return filaDatos<RespuestaRpcReserva>(filas);
    });

    if (!datos) {
      return errorReserva("error_interno");
    }

    if (esRespuestaValida(datos)) {
      return {
        ok: true,
        cita: datos.cita,
        tokenConfirmacion: datos.tokenConfirmacion,
        expiraEn: datos.expiraEn,
        repetida: datos.repetida,
      };
    }

    const codigo = datos.codigo;
    if (typeof codigo === "string" && Object.hasOwn(ERRORES_RESERVA, codigo)) {
      const reintentar =
        typeof datos.reintentarEnSegundos === "number" &&
        Number.isFinite(datos.reintentarEnSegundos)
          ? datos.reintentarEnSegundos
          : undefined;
      return errorReserva(codigo as CodigoErrorReserva, reintentar);
    }

    return errorReserva("error_interno");
  } catch (error) {
    registrarFallo("reserva_publica", error);
    // No se registran datos del cliente ni tokens. El detalle interno queda
    // fuera de la respuesta pública.
    return errorReserva("error_interno");
  }
}

async function consultarCitaPorToken(
  slug: string | null,
  token: string,
): Promise<CitaPublicaPorToken | null> {
  const datos = await conAnonimo(async (db) => {
    const filas = await db.execute(
      sql`select public.cita_publica_por_token(
        ${slug}::text,
        ${token}::text
      ) as datos`,
    );
    return filaDatos<CitaPublicaPorToken>(filas);
  });
  return datos;
}

/**
 * Lectura pública de la cita para la página de confirmación. Exige slug y
 * token válidos y vigentes; la RPC solo devuelve los datos de la cita, nunca
 * nombre, teléfono ni correo del cliente.
 */
export async function obtenerCitaPublicaPorToken(
  slug: string,
  token: string,
): Promise<CitaPublicaPorToken | null> {
  if (!esSlugPublicoValido(slug)) {
    return null;
  }
  const tokenNormalizado = normalizarTokenConfirmacion(token);
  if (!tokenNormalizado) {
    return null;
  }
  return consultarCitaPorToken(slug, tokenNormalizado);
}

/**
 * Lectura pública de la cita para generar el archivo `.ics`. El token es
 * único global y opaco; no se necesita slug.
 */
export async function obtenerCitaPublicaParaCalendario(
  token: string,
): Promise<CitaPublicaPorToken | null> {
  const tokenNormalizado = normalizarTokenConfirmacion(token);
  if (!tokenNormalizado) {
    return null;
  }
  return consultarCitaPorToken(null, tokenNormalizado);
}
