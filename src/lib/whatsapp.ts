import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * Adaptador de WhatsApp Cloud API (Meta) mediante `fetch`, sin SDK.
 *
 * - `WHATSAPP_ENABLED=true` habilita el envío real. Con cualquier otro valor
 *   el canal queda apagado y los recordatorios de WhatsApp se omiten.
 * - `WHATSAPP_MODO_PRUEBA=true` simula el envío sin llamar a Meta; se usa en
 *   pruebas y desarrollo normal.
 * - Sin credenciales en modo real devuelve un fallo no reintentable.
 * - Los errores se resumen en códigos cortos (`error_http_429`, `error_red`,
 *   ...) sin incluir teléfonos, cuerpos de respuesta ni secretos.
 *
 * Este módulo es solo de servidor: usa `node:crypto` y nunca debe importarse
 * desde un componente cliente.
 */

export interface BotonWhatsapp {
  /** Payload que Meta devuelve en el webhook cuando el cliente toca el botón. */
  id: string;
  /** Texto aprobado en la plantilla; se documenta y se usa en pruebas. */
  titulo: string;
}

export interface MensajeWhatsapp {
  /** Teléfono E.164 con `+57`. El adaptador lo convierte al formato de Meta. */
  para: string;
  plantilla: string;
  idioma: string;
  parametrosCuerpo: string[];
  botones: BotonWhatsapp[];
}

export type ResultadoEnvioWhatsapp =
  | { ok: true; modoPrueba: boolean; id: string | null }
  | { ok: false; codigo: string; reintentable: boolean };

export interface AdaptadorWhatsapp {
  enviar(mensaje: MensajeWhatsapp): Promise<ResultadoEnvioWhatsapp>;
}

export interface OpcionesAdaptadorWhatsapp {
  habilitado?: boolean;
  modoPrueba?: boolean;
  token?: string;
  phoneId?: string;
  version?: string;
  fetchImpl?: typeof fetch;
}

const URL_GRAFO = "https://graph.facebook.com";
const VERSION_GRAFO_POR_DEFECTO = "v21.0";
const TIEMPO_MAXIMO_MS = 10_000;

/** Bandera de servidor para habilitar el canal de WhatsApp. */
export function whatsappHabilitado(): boolean {
  return process.env.WHATSAPP_ENABLED === "true";
}

/** Bandera de servidor para no enviar mensajes reales en tests y desarrollo. */
export function whatsappEnModoPrueba(): boolean {
  return process.env.WHATSAPP_MODO_PRUEBA === "true";
}

/** Token opaco de 64 hex para los botones Confirmar/Cancelar. */
export function generarTokenWhatsapp(): string {
  return randomBytes(32).toString("hex");
}

/** SHA-256 hexadecimal del token; es lo único que se guarda en la base. */
export function hashTokenWhatsapp(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Firma el cuerpo crudo con HMAC-SHA-256 y el secreto de la app de Meta.
 * Meta envía el resultado en `X-Hub-Signature-256` con prefijo `sha256=`.
 */
export function firmarCuerpoWhatsapp(cuerpo: string, secreto: string): string {
  const firma = createHmac("sha256", secreto)
    .update(cuerpo, "utf8")
    .digest("hex");
  return `sha256=${firma}`;
}

/**
 * Verifica la firma `X-Hub-Signature-256` en tiempo constante. Una firma
 * ausente, con otro algoritmo o con longitud distinta devuelve `false`.
 */
export function verificarFirmaWhatsapp(
  cuerpo: string,
  firma: string | null | undefined,
  secreto: string,
): boolean {
  if (!firma || !secreto) {
    return false;
  }
  const coincidencia = /^sha256=([0-9a-f]{64})$/i.exec(firma.trim());
  if (!coincidencia) {
    return false;
  }
  const esperado = createHmac("sha256", secreto)
    .update(cuerpo, "utf8")
    .digest();
  const recibido = Buffer.from(coincidencia[1], "hex");
  if (recibido.length !== esperado.length) {
    return false;
  }
  return timingSafeEqual(recibido, esperado);
}

function telefonoParaMeta(valor: string): string | null {
  const digitos = valor.replace(/\D/g, "");
  return /^57\d{10}$/.test(digitos) ? digitos : null;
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

function componentesDePlantilla(mensaje: MensajeWhatsapp): unknown[] {
  const componentes: unknown[] = [
    {
      type: "body",
      parameters: mensaje.parametrosCuerpo.map((texto) => ({
        type: "text",
        text: texto,
      })),
    },
  ];

  mensaje.botones.forEach((boton, indice) => {
    componentes.push({
      type: "button",
      sub_type: "quick_reply",
      index: String(indice),
      parameters: [{ type: "payload", payload: boton.id }],
    });
  });

  return componentes;
}

/**
 * Crea un adaptador de WhatsApp. Por defecto lee `WHATSAPP_ENABLED`,
 * `WHATSAPP_MODO_PRUEBA`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` y
 * `WHATSAPP_GRAPH_VERSION` del entorno en cada envío.
 */
export function crearAdaptadorWhatsapp(
  opciones: OpcionesAdaptadorWhatsapp = {},
): AdaptadorWhatsapp {
  return {
    async enviar(mensaje: MensajeWhatsapp): Promise<ResultadoEnvioWhatsapp> {
      const habilitado = opciones.habilitado ?? whatsappHabilitado();
      if (!habilitado) {
        return {
          ok: false,
          codigo: "whatsapp_deshabilitado",
          reintentable: false,
        };
      }

      const modoPrueba = opciones.modoPrueba ?? whatsappEnModoPrueba();
      if (modoPrueba) {
        return { ok: true, modoPrueba: true, id: null };
      }

      const token = (opciones.token ?? process.env.WHATSAPP_TOKEN)?.trim();
      const phoneId = (
        opciones.phoneId ?? process.env.WHATSAPP_PHONE_ID
      )?.trim();
      const version =
        (opciones.version ?? process.env.WHATSAPP_GRAPH_VERSION)?.trim() ||
        VERSION_GRAFO_POR_DEFECTO;
      if (!token || !phoneId) {
        return {
          ok: false,
          codigo: "whatsapp_no_configurado",
          reintentable: false,
        };
      }

      const para = telefonoParaMeta(mensaje.para);
      if (!para) {
        return {
          ok: false,
          codigo: "telefono_invalido",
          reintentable: false,
        };
      }

      const fetchImpl = opciones.fetchImpl ?? fetch;
      let respuesta: Response;
      try {
        respuesta = await fetchImpl(
          `${URL_GRAFO}/${encodeURIComponent(version)}/${encodeURIComponent(phoneId)}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              messaging_product: "whatsapp",
              to: para,
              type: "template",
              template: {
                name: mensaje.plantilla,
                language: { code: mensaje.idioma },
                components: componentesDePlantilla(mensaje),
              },
            }),
            signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
          },
        );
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
        const cuerpo = (await respuesta.json()) as {
          messages?: Array<{ id?: unknown }>;
        };
        const id =
          Array.isArray(cuerpo.messages) &&
          typeof cuerpo.messages[0]?.id === "string"
            ? cuerpo.messages[0].id
            : null;
        return { ok: true, modoPrueba: false, id };
      } catch {
        return { ok: true, modoPrueba: false, id: null };
      }
    },
  };
}

export function adaptadorWhatsappPorDefecto(): AdaptadorWhatsapp {
  return crearAdaptadorWhatsapp();
}
