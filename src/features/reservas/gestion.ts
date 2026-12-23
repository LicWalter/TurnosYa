import { registrarFallo } from "@/lib/observabilidad/servidor";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { conAnonimo } from "@/lib/db/tenant";
import { esSlugPublicoValido } from "./publico";
import { instanteIso, normalizarTokenConfirmacion } from "./schemas";
import { ESTADOS_CITA_PUBLICA } from "./types";

/**
 * Gestión de una cita sin cuenta mediante el enlace opaco. Todas las reglas
 * (token, negocio, horario, solapamiento y límite de intentos) se validan en
 * las RPC de la migración 0020; aquí solo se traduce el resultado.
 */

export const esquemaAccionGestion = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("cancelar"), token: z.string().max(128) }),
  z.object({
    accion: z.literal("reprogramar"),
    token: z.string().max(128),
    inicio: instanteIso,
    miembroId: z.uuid().nullable().optional(),
  }),
]);

export type AccionGestion = z.infer<typeof esquemaAccionGestion>;

const esquemaCitaGestion = z.object({
  negocio: z.object({ nombre: z.string(), slug: z.string() }),
  servicio: z.object({
    id: z.uuid(),
    nombre: z.string(),
    duracionMin: z.number(),
    precioCentavos: z.number(),
  }),
  profesional: z.string(),
  miembroId: z.uuid(),
  inicio: z.string(),
  fin: z.string(),
  estado: z.enum(ESTADOS_CITA_PUBLICA),
  gestionable: z.boolean(),
});

export type CitaGestion = z.infer<typeof esquemaCitaGestion>;

const ERRORES_GESTION = {
  datos_invalidos: [400, "Revisa los datos e inténtalo de nuevo."],
  enlace_invalido: [
    404,
    "Este enlace ya no es válido. Escríbele al negocio para cambiar tu cita.",
  ],
  cita_cerrada: [409, "Esta cita ya no se puede cambiar."],
  cita_iniciada: [
    409,
    "La hora de tu cita ya pasó. Escríbele al negocio si necesitas ayuda.",
  ],
  mismo_horario: [409, "Tu cita ya está a esa hora. Elige una diferente."],
  servicio_no_disponible: [
    409,
    "Este servicio ya no se ofrece en línea. Escríbele al negocio.",
  ],
  profesional_no_disponible: [
    409,
    "Ese profesional ya no está disponible. Elige otra hora.",
  ],
  horario_no_disponible: [
    409,
    "Ese horario ya no está disponible. Elige otra hora.",
  ],
  conflicto_horario: [
    409,
    "Ese horario acaba de ocuparse. Tu cita sigue igual; elige otra hora.",
  ],
  demasiados_intentos: [
    429,
    "Hiciste demasiados intentos seguidos. Espera unos minutos.",
  ],
  error_interno: [
    500,
    "No pudimos guardar el cambio. Tu cita sigue igual; inténtalo de nuevo.",
  ],
} as const satisfies Record<string, readonly [number, string]>;

export type CodigoErrorGestion = keyof typeof ERRORES_GESTION;

export type ResultadoGestion =
  | { ok: true }
  | {
      ok: false;
      codigo: CodigoErrorGestion;
      mensaje: string;
      estadoHttp: number;
      reintentarEnSegundos?: number;
    };

export function errorGestion(
  codigo: CodigoErrorGestion,
  reintentarEnSegundos?: number,
): ResultadoGestion {
  const [estadoHttp, mensaje] = ERRORES_GESTION[codigo];
  return {
    ok: false,
    codigo,
    mensaje,
    estadoHttp,
    ...(reintentarEnSegundos ? { reintentarEnSegundos } : {}),
  };
}

const esquemaRespuestaRpc = z.object({
  ok: z.boolean(),
  codigo: z.string().optional(),
  reintentarEnSegundos: z.number().optional(),
});

function primerDato(filas: unknown): unknown {
  return Array.from(filas as readonly { datos: unknown }[])[0]?.datos ?? null;
}

/** Cita del enlace, sin datos personales del cliente. */
export async function obtenerCitaGestion(
  slug: string,
  token: string,
): Promise<CitaGestion | null> {
  const normalizado = normalizarTokenConfirmacion(token);
  if (!normalizado || !esSlugPublicoValido(slug)) {
    return null;
  }
  const datos = await conAnonimo(async (db) =>
    primerDato(
      await db.execute(
        sql`select public.cita_gestion_por_token(${slug}::text, ${normalizado}::text) as datos`,
      ),
    ),
  );
  return datos === null ? null : esquemaCitaGestion.parse(datos);
}

export async function gestionarCita(
  slug: string,
  accion: AccionGestion,
  claveLimite: string,
): Promise<ResultadoGestion> {
  const token = normalizarTokenConfirmacion(accion.token);
  if (!token || !esSlugPublicoValido(slug)) {
    return errorGestion("enlace_invalido");
  }
  const consulta =
    accion.accion === "cancelar"
      ? sql`select public.cancelar_cita_publica(
          ${slug}::text, ${token}::text, ${claveLimite}::text
        ) as datos`
      : sql`select public.reprogramar_cita_publica(
          ${slug}::text, ${token}::text, ${accion.inicio}::timestamptz,
          ${accion.miembroId ?? null}::uuid, ${claveLimite}::text
        ) as datos`;
  try {
    const respuesta = esquemaRespuestaRpc.parse(
      await conAnonimo(async (db) => primerDato(await db.execute(consulta))),
    );
    if (respuesta.ok) {
      return { ok: true };
    }
    const codigo = respuesta.codigo ?? "";
    return Object.hasOwn(ERRORES_GESTION, codigo)
      ? errorGestion(
          codigo as CodigoErrorGestion,
          respuesta.reintentarEnSegundos,
        )
      : errorGestion("error_interno");
  } catch (error) {
    registrarFallo("gestion_cita", error);
    // Sin detalles internos ni tokens en la respuesta pública.
    return errorGestion("error_interno");
  }
}
