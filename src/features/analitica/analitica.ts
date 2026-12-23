import type { CaptureResult, PostHog } from "posthog-js";

/** Uso del panel, solo si el dueño aceptó. Nunca en la página pública. */

export interface ConfigAnalitica {
  usuarioId: string;
  clave: string;
  host: string;
}

/** Únicos eventos y propiedades permitidos: sin datos de personas. */
export interface EventosAnalitica {
  seccion_vista: { seccion: string };
}

export type PreferenciaAnalitica = "si" | "no";

const PREFIJO = "turnoya:analitica:";
const EVENTO_CAMBIO = "turnoya:analitica";
const PROPIEDADES = [
  "token",
  "distinct_id",
  "seccion",
  "$lib",
  "$lib_version",
  "$os",
  "$browser",
  "$device_type",
  "$session_id",
  "$insert_id",
  "$time",
  "$process_person_profile",
];

export function leerPreferencia(
  usuarioId: string,
): PreferenciaAnalitica | null {
  try {
    const valor = window.localStorage.getItem(PREFIJO + usuarioId);
    return valor === "si" || valor === "no" ? valor : null;
  } catch {
    // Sin almacenamiento no se puede recordar la respuesta: no se pregunta.
    return "no";
  }
}

export function guardarPreferencia(
  usuarioId: string,
  valor: PreferenciaAnalitica,
): void {
  try {
    window.localStorage.setItem(PREFIJO + usuarioId, valor);
  } catch {
    // Almacenamiento bloqueado.
  }
  window.dispatchEvent(new Event(EVENTO_CAMBIO));
}

export function suscribirPreferencia(avisar: () => void): () => void {
  window.addEventListener(EVENTO_CAMBIO, avisar);
  return () => window.removeEventListener(EVENTO_CAMBIO, avisar);
}

/** Descarta direcciones, referencias y cualquier propiedad no prevista. */
export function filtrarEvento(
  evento: CaptureResult | null,
): CaptureResult | null {
  if (evento?.event !== "seccion_vista") {
    return null;
  }
  return {
    uuid: evento.uuid,
    event: evento.event,
    timestamp: evento.timestamp,
    properties: {
      ...Object.fromEntries(
        PROPIEDADES.filter((clave) => clave in evento.properties).map(
          (clave) => [clave, evento.properties[clave]],
        ),
      ),
      $geoip_disable: true,
    },
  };
}

let cliente: Promise<PostHog> | null = null;

function obtenerCliente({ clave, host }: ConfigAnalitica): Promise<PostHog> {
  cliente ??= import("posthog-js").then(({ default: posthog }) => {
    posthog.init(clave, {
      api_host: host,
      persistence: "localStorage",
      person_profiles: "never",
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_performance: false,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      capture_exceptions: false,
      rageclick: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: true,
      save_referrer: false,
      save_campaign_params: false,
      disable_compression: true,
      // El panel exige iniciar sesión: el filtro de bots solo estorba.
      opt_out_useragent_filter: true,
      before_send: filtrarEvento,
    });
    return posthog;
  });
  return cliente;
}

export async function capturar<E extends keyof EventosAnalitica>(
  config: ConfigAnalitica,
  evento: E,
  propiedades: EventosAnalitica[E],
): Promise<void> {
  try {
    const posthog = await obtenerCliente(config);
    // Pudo retirar el permiso mientras cargaba.
    if (leerPreferencia(config.usuarioId) === "si") {
      posthog.capture(evento, propiedades);
    }
  } catch {
    // Bloqueador o sin red: la analítica es opcional.
  }
}

/** Olvida el identificador anónimo de este navegador. */
export function olvidarAnalitica(): void {
  void cliente?.then((posthog) => posthog.reset(true)).catch(() => undefined);
  try {
    for (const clave of Object.keys(window.localStorage)) {
      if (clave.startsWith("ph_")) {
        window.localStorage.removeItem(clave);
      }
    }
  } catch {
    // Almacenamiento bloqueado.
  }
}
