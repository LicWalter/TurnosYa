import { sendNotification, WebPushError } from "web-push";

/**
 * Adaptador de notificaciones push (Web Push con claves VAPID).
 *
 * - `PUSH_MODO_PRUEBA=true` simula el envío sin red.
 * - Los errores son códigos cortos, sin el endpoint ni las claves.
 */
export interface SuscripcionPush {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface MensajePush {
  /** Avisos con la misma etiqueta se reemplazan en el dispositivo. */
  etiqueta: string;
  titulo: string;
  cuerpo: string;
}

export type ResultadoEnvioPush =
  | { ok: true }
  | {
      ok: false;
      codigo: string;
      reintentable: boolean;
      /** El navegador ya no acepta avisos: hay que borrar la suscripción. */
      caducada: boolean;
    };

export interface AdaptadorPush {
  enviar(
    suscripcion: SuscripcionPush,
    mensaje: MensajePush,
  ): Promise<ResultadoEnvioPush>;
}

const TIEMPO_MAXIMO_MS = 10_000;
const VIGENCIA_SEGUNDOS = 24 * 60 * 60;

/** Servicios de push de los navegadores. Nadie más recibe peticiones. */
const SERVICIOS = [
  /^fcm\.googleapis\.com$/,
  /\.push\.services\.mozilla\.com$/,
  /\.push\.apple\.com$/,
  /\.notify\.windows\.com$/,
];

/**
 * El endpoint lo entrega el navegador, así que no es de fiar: sin esta lista
 * el servidor podría acabar llamando a cualquier dirección.
 */
export function esEndpointPushValido(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    SERVICIOS.some((servicio) => servicio.test(url.hostname))
  );
}

function leerClaves() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  return publicKey && privateKey && subject
    ? { publicKey, privateKey, subject }
    : null;
}

/** Clave que necesita el navegador; `null` si push no está configurado. */
export function obtenerClavePublicaPush(): string | null {
  return leerClaves()?.publicKey ?? null;
}

export function crearAdaptadorPush(
  enviarPush: typeof sendNotification = sendNotification,
): AdaptadorPush {
  const fallo = (codigo: string, reintentable = false, caducada = false) =>
    ({ ok: false, codigo, reintentable, caducada }) as const;

  return {
    async enviar(suscripcion, mensaje) {
      if (!esEndpointPushValido(suscripcion.endpoint)) {
        return fallo("endpoint_no_permitido", false, true);
      }
      if (process.env.PUSH_MODO_PRUEBA === "true") {
        return { ok: true };
      }
      const claves = leerClaves();
      if (!claves) {
        return fallo("push_no_configurado");
      }
      try {
        await enviarPush(
          {
            endpoint: suscripcion.endpoint,
            keys: { p256dh: suscripcion.p256dh, auth: suscripcion.auth },
          },
          JSON.stringify(mensaje),
          {
            vapidDetails: claves,
            TTL: VIGENCIA_SEGUNDOS,
            timeout: TIEMPO_MAXIMO_MS,
            urgency: "high",
          },
        );
        return { ok: true };
      } catch (error) {
        if (error instanceof WebPushError) {
          const estado = error.statusCode;
          return fallo(
            `error_http_${estado}`,
            estado === 408 || estado === 429 || estado >= 500,
            estado === 404 || estado === 410,
          );
        }
        // Los fallos de red traen `code`; el resto son claves o datos inválidos.
        const deRed =
          error instanceof Error &&
          ("code" in error || error.message === "Socket timeout");
        return deRed ? fallo("error_red", true) : fallo("push_invalido");
      }
    },
  };
}
