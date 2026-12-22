import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/**
 * Adaptador de Wompi Colombia mediante `fetch`, sin SDK. Solo de servidor.
 *
 * - `PAGOS_ENABLED=true` habilita los cobros. Con otro valor no se ofrecen.
 * - `PAGOS_MODO_PRUEBA=true` simula Wompi sin red (pruebas y desarrollo). Se
 *   ignora si hay una llave privada de producción: regalaría planes.
 * - El ambiente sale del prefijo de la llave privada, así una llave de
 *   sandbox nunca se usa contra producción.
 * - Los errores son códigos cortos, sin correos, tokens ni cuerpos.
 */

const URL_SANDBOX = "https://sandbox.wompi.co/v1";
const URL_PRODUCCION = "https://production.wompi.co/v1";
const TIEMPO_MAXIMO_MS = 15_000;

export type EstadoTransaccion =
  "pendiente" | "aprobado" | "rechazado" | "error" | "anulado";

export interface TransaccionPago {
  id: string;
  referencia: string;
  estado: EstadoTransaccion;
  montoCentavos: number;
}

/** `seguro: true` significa que Wompi no creó la transacción. */
export type ErrorPago = { ok: false; codigo: string; seguro: boolean };

export interface AceptacionPago {
  terminos: { token: string; enlace: string };
  datos: { token: string; enlace: string };
}

export interface AdaptadorPagos {
  obtenerAceptacion(): Promise<AceptacionPago | null>;
  crearFuente(datos: {
    token: string;
    correo: string;
    aceptaTerminos: string;
    aceptaDatos: string;
  }): Promise<{ ok: true; id: string } | ErrorPago>;
  cobrar(datos: {
    referencia: string;
    montoCentavos: number;
    correo: string;
    fuente: string;
  }): Promise<{ ok: true; transaccion: TransaccionPago } | ErrorPago>;
  consultar(id: string): Promise<TransaccionPago | null>;
}

export interface ConfigPagos {
  modoPrueba: boolean;
  url: string;
  llavePublica: string;
  llavePrivada: string;
  secretoIntegridad: string;
}

export function obtenerConfigPagos(
  entorno: Record<string, string | undefined> = process.env,
): ConfigPagos | null {
  if (entorno.PAGOS_ENABLED !== "true") {
    return null;
  }
  const llavePublica = entorno.WOMPI_PUBLIC_KEY?.trim() ?? "";
  const llavePrivada = entorno.WOMPI_PRIVATE_KEY?.trim() ?? "";
  const secretoIntegridad = entorno.WOMPI_INTEGRITY_SECRET?.trim() ?? "";
  const produccion = llavePrivada.startsWith("prv_prod_");
  if (entorno.PAGOS_MODO_PRUEBA === "true" && !produccion) {
    return {
      modoPrueba: true,
      url: "",
      llavePublica: "",
      llavePrivada: "",
      secretoIntegridad: "",
    };
  }
  const ambiente = produccion ? "prod" : "test";
  if (
    !llavePrivada.startsWith(`prv_${ambiente}_`) ||
    !llavePublica.startsWith(`pub_${ambiente}_`) ||
    !secretoIntegridad.startsWith(`${ambiente}_integrity_`)
  ) {
    return null;
  }
  return {
    modoPrueba: false,
    url: produccion ? URL_PRODUCCION : URL_SANDBOX,
    llavePublica,
    llavePrivada,
    secretoIntegridad,
  };
}

function sha256(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

/** Firma de integridad: referencia + monto en centavos + moneda + secreto. */
export function firmarIntegridad(
  referencia: string,
  montoCentavos: number,
  secreto: string,
): string {
  return sha256(`${referencia}${montoCentavos}COP${secreto}`);
}

const esquemaEvento = z.object({
  event: z.string().min(1),
  data: z.record(z.string(), z.unknown()),
  timestamp: z.number().int(),
  signature: z.object({
    properties: z.array(z.string()).min(1),
    checksum: z.string(),
  }),
});

export type EventoPago = z.infer<typeof esquemaEvento>;

function valorEnRuta(datos: unknown, ruta: string): string | null {
  let actual: unknown = datos;
  for (const clave of ruta.split(".")) {
    if (
      typeof actual !== "object" ||
      actual === null ||
      !Object.hasOwn(actual, clave)
    ) {
      return null;
    }
    actual = (actual as Record<string, unknown>)[clave];
  }
  return typeof actual === "string" || typeof actual === "number"
    ? String(actual)
    : null;
}

/** Valida forma y checksum. `null` si algo no coincide. */
export function verificarEventoPago(
  cuerpo: unknown,
  secreto: string,
): EventoPago | null {
  const validado = esquemaEvento.safeParse(cuerpo);
  if (!validado.success || !secreto) {
    return null;
  }
  const { data, timestamp, signature } = validado.data;
  const valores = signature.properties.map((ruta) => valorEnRuta(data, ruta));
  if (valores.includes(null) || !/^[0-9a-f]{64}$/i.test(signature.checksum)) {
    return null;
  }
  const esperado = sha256(`${valores.join("")}${timestamp}${secreto}`);
  return timingSafeEqual(
    Buffer.from(esperado, "hex"),
    Buffer.from(signature.checksum, "hex"),
  )
    ? validado.data
    : null;
}

const ESTADOS: Record<string, EstadoTransaccion> = {
  PENDING: "pendiente",
  APPROVED: "aprobado",
  DECLINED: "rechazado",
  VOIDED: "anulado",
  ERROR: "error",
};

const esquemaTransaccion = z.object({
  data: z.object({
    id: z.string().min(1),
    reference: z.string(),
    status: z.string(),
    amount_in_cents: z.number().int(),
    currency: z.literal("COP"),
  }),
});

function leerTransaccion(json: unknown): TransaccionPago | null {
  const validado = esquemaTransaccion.safeParse(json);
  if (!validado.success) {
    return null;
  }
  const { id, reference, status, amount_in_cents } = validado.data.data;
  return {
    id,
    referencia: reference,
    // Un estado desconocido no es final: se vuelve a consultar.
    estado: ESTADOS[status] ?? "pendiente",
    montoCentavos: amount_in_cents,
  };
}

const esquemaContrato = z.object({
  acceptance_token: z.string().min(1),
  permalink: z.url({ protocol: /^https$/ }),
});
const esquemaComercio = z.object({
  data: z.object({
    presigned_acceptance: esquemaContrato,
    presigned_personal_data_auth: esquemaContrato,
  }),
});
const esquemaFuente = z.object({
  data: z.object({
    id: z.union([z.number().int(), z.string().min(1)]),
    status: z.string(),
  }),
});

export const TOKEN_PRUEBA_APROBADO = "tok_prueba_aprobado";
export const TOKEN_PRUEBA_RECHAZADO = "tok_prueba_rechazado";

/** Wompi simulado: aprueba o rechaza según el token, sin red. */
function crearAdaptadorPrueba(): AdaptadorPagos {
  const contrato = { token: "prueba", enlace: "https://wompi.com/es/co" };
  return {
    obtenerAceptacion: async () => ({ terminos: contrato, datos: contrato }),
    crearFuente: async ({ token }) =>
      token === TOKEN_PRUEBA_APROBADO || token === TOKEN_PRUEBA_RECHAZADO
        ? { ok: true, id: token }
        : { ok: false, codigo: "error_http_422", seguro: true },
    cobrar: async ({ referencia, montoCentavos, fuente }) => ({
      ok: true,
      transaccion: {
        id: `prueba-${referencia}`,
        referencia,
        estado: fuente === TOKEN_PRUEBA_APROBADO ? "aprobado" : "rechazado",
        montoCentavos,
      },
    }),
    consultar: async () => null,
  };
}

export function crearAdaptadorPagos(
  config: ConfigPagos,
  fetchImpl: typeof fetch = fetch,
): AdaptadorPagos {
  if (config.modoPrueba) {
    return crearAdaptadorPrueba();
  }

  async function llamar(
    ruta: string,
    opciones: { cabeceras?: Record<string, string>; cuerpo?: unknown } = {},
  ): Promise<{ estado: number; json: unknown } | null> {
    try {
      const respuesta = await fetchImpl(`${config.url}${ruta}`, {
        method: opciones.cuerpo ? "POST" : "GET",
        headers: {
          ...(opciones.cabeceras ?? {
            Authorization: `Bearer ${config.llavePrivada}`,
          }),
          ...(opciones.cuerpo ? { "Content-Type": "application/json" } : {}),
        },
        body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
      });
      return {
        estado: respuesta.status,
        json: await respuesta.json().catch(() => null),
      };
    } catch {
      return null;
    }
  }

  return {
    async obtenerAceptacion() {
      const respuesta = await llamar("/merchants/info", {
        cabeceras: { "x-merchant-public-key": config.llavePublica },
      });
      const validado = esquemaComercio.safeParse(respuesta?.json);
      if (!validado.success) {
        return null;
      }
      const { presigned_acceptance: a, presigned_personal_data_auth: d } =
        validado.data.data;
      return {
        terminos: { token: a.acceptance_token, enlace: a.permalink },
        datos: { token: d.acceptance_token, enlace: d.permalink },
      };
    },

    async crearFuente({ token, correo, aceptaTerminos, aceptaDatos }) {
      const respuesta = await llamar("/payment_sources", {
        cuerpo: {
          type: "CARD",
          token,
          customer_email: correo,
          acceptance_token: aceptaTerminos,
          accept_personal_auth: aceptaDatos,
        },
      });
      if (!respuesta) {
        return { ok: false, codigo: "error_red", seguro: true };
      }
      const validado = esquemaFuente.safeParse(respuesta.json);
      if (respuesta.estado >= 400 || !validado.success) {
        return {
          ok: false,
          codigo: `error_http_${respuesta.estado}`,
          seguro: true,
        };
      }
      return validado.data.data.status === "AVAILABLE"
        ? { ok: true, id: String(validado.data.data.id) }
        : { ok: false, codigo: "fuente_no_disponible", seguro: true };
    },

    async cobrar({ referencia, montoCentavos, correo, fuente }) {
      const respuesta = await llamar("/transactions", {
        cuerpo: {
          amount_in_cents: montoCentavos,
          currency: "COP",
          signature: firmarIntegridad(
            referencia,
            montoCentavos,
            config.secretoIntegridad,
          ),
          customer_email: correo,
          payment_method: { installments: 1 },
          reference: referencia,
          payment_source_id: Number(fuente),
          recurrent: true,
        },
      });
      if (!respuesta) {
        return { ok: false, codigo: "error_red", seguro: false };
      }
      const transaccion = leerTransaccion(respuesta.json);
      if (respuesta.estado < 400 && transaccion) {
        return { ok: true, transaccion };
      }
      // Solo un rechazo explícito y ajeno a la referencia prueba que no hay
      // cobro. Una referencia repetida indica que el intento anterior entró.
      const seguro =
        [400, 401, 403, 404, 422].includes(respuesta.estado) &&
        !/referenc/i.test(JSON.stringify(respuesta.json ?? ""));
      return {
        ok: false,
        codigo: `error_http_${respuesta.estado}`,
        seguro,
      };
    },

    async consultar(id) {
      const respuesta = await llamar(`/transactions/${encodeURIComponent(id)}`);
      return respuesta && respuesta.estado < 400
        ? leerTransaccion(respuesta.json)
        : null;
    },
  };
}
