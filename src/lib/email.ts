/**
 * Adaptador de correo transaccional con Resend mediante `fetch` (sin SDK).
 *
 * - `CORREOS_MODO_PRUEBA=true` simula el envío sin llamar a Resend ni escribir
 *   correos reales; se usa en tests y desarrollo normal.
 * - Sin credenciales en modo real devuelve un fallo no reintentable.
 * - Los errores se resumen en códigos cortos (`error_http_429`, `error_red`,
 *   ...) sin incluir direcciones, cuerpos de respuesta ni secretos, para que
 *   nunca lleguen datos personales a logs o a `reminders.ultimo_error`.
 */

export interface CorreoSalida {
  para: string;
  asunto: string;
  texto: string;
  html?: string;
}

export type ResultadoEnvioCorreo =
  | { ok: true; modoPrueba: boolean; id: string | null }
  | { ok: false; codigo: string; reintentable: boolean };

export interface AdaptadorCorreo {
  enviar(mensaje: CorreoSalida): Promise<ResultadoEnvioCorreo>;
}

export interface OpcionesAdaptadorCorreo {
  modoPrueba?: boolean;
  apiKey?: string;
  remitente?: string;
  fetchImpl?: typeof fetch;
}

const URL_RESEND = "https://api.resend.com/emails";
const TIEMPO_MAXIMO_MS = 10_000;

/** Bandera de servidor para no enviar correos reales en tests y desarrollo. */
export function correosEnModoPrueba(): boolean {
  return process.env.CORREOS_MODO_PRUEBA === "true";
}

function estadoHttpReintentable(estado: number): boolean {
  return (
    estado === 408 ||
    estado === 409 ||
    estado === 425 ||
    estado === 429 ||
    estado >= 500
  );
}

/**
 * Crea un adaptador de correo. Por defecto lee `CORREOS_MODO_PRUEBA`,
 * `RESEND_API_KEY` y `EMAIL_FROM` del entorno en cada envío.
 */
export function crearAdaptadorCorreo(
  opciones: OpcionesAdaptadorCorreo = {},
): AdaptadorCorreo {
  return {
    async enviar(mensaje: CorreoSalida): Promise<ResultadoEnvioCorreo> {
      const modoPrueba = opciones.modoPrueba ?? correosEnModoPrueba();
      if (modoPrueba) {
        return { ok: true, modoPrueba: true, id: null };
      }

      const apiKey = (opciones.apiKey ?? process.env.RESEND_API_KEY)?.trim();
      const remitente = (opciones.remitente ?? process.env.EMAIL_FROM)?.trim();
      if (!apiKey || !remitente) {
        return {
          ok: false,
          codigo: "correo_no_configurado",
          reintentable: false,
        };
      }

      const fetchImpl = opciones.fetchImpl ?? fetch;
      let respuesta: Response;
      try {
        respuesta = await fetchImpl(URL_RESEND, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: remitente,
            to: [mensaje.para],
            subject: mensaje.asunto,
            text: mensaje.texto,
            ...(mensaje.html ? { html: mensaje.html } : {}),
          }),
          signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
        });
      } catch {
        return { ok: false, codigo: "error_red", reintentable: true };
      }

      if (!respuesta.ok) {
        return {
          ok: false,
          codigo: `error_http_${respuesta.status}`,
          reintentable: estadoHttpReintentable(respuesta.status),
        };
      }

      try {
        const cuerpo = (await respuesta.json()) as { id?: unknown };
        return {
          ok: true,
          modoPrueba: false,
          id: typeof cuerpo.id === "string" ? cuerpo.id : null,
        };
      } catch {
        return { ok: true, modoPrueba: false, id: null };
      }
    },
  };
}

export function adaptadorCorreoPorDefecto(): AdaptadorCorreo {
  return crearAdaptadorCorreo();
}
