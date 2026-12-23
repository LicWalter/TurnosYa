import type { ErrorEvent } from "@sentry/nextjs";

/**
 * Quita datos personales de lo que sale hacia Sentry. Los errores de Drizzle
 * incluyen los parámetros de la consulta (nombre, teléfono, correo) y las
 * rutas públicas llevan el token de la cita.
 */
export function limpiarTexto(texto: string): string {
  return texto
    .replace(/\bparams:[\s\S]*$/i, "params: [oculto]")
    .replace(/[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+/g, "[correo]")
    .replace(/[A-Za-z0-9_-]{40,}(?:\.[A-Za-z0-9_-]+)*/g, "[token]")
    .replace(/\+?(?<![\w-])\d(?:[ -]?\d){8,14}(?![\w-])/g, "[numero]")
    .replace(/[?#]\S*/g, "")
    .slice(0, 500);
}

const limpiar = (texto: string | undefined) =>
  texto === undefined ? undefined : limpiarTexto(texto);

/**
 * Reconstruye el evento solo con lo que hace falta para corregir el fallo. Lo
 * que no aparece aquí (usuario, cookies, cuerpos, cabeceras, migas) no se
 * envía, aunque una versión nueva del SDK empiece a recogerlo.
 */
export function limpiarEvento(evento: ErrorEvent): ErrorEvent {
  const ruta = evento.contexts?.nextjs;
  return {
    type: undefined,
    event_id: evento.event_id,
    timestamp: evento.timestamp,
    platform: evento.platform,
    level: evento.level,
    environment: evento.environment,
    release: evento.release,
    sdk: evento.sdk,
    debug_meta: evento.debug_meta,
    transaction: limpiar(evento.transaction),
    message: limpiar(evento.message),
    ...(typeof evento.tags?.codigo === "string"
      ? { tags: { codigo: evento.tags.codigo } }
      : {}),
    ...(ruta
      ? {
          contexts: {
            nextjs: {
              router_path: ruta.router_path,
              route_type: ruta.route_type,
            },
          },
        }
      : {}),
    exception: {
      values: evento.exception?.values?.map((valor) => ({
        type: valor.type,
        value: limpiar(valor.value),
        mechanism: valor.mechanism && {
          type: valor.mechanism.type,
          handled: valor.mechanism.handled,
        },
        stacktrace: valor.stacktrace && {
          frames: valor.stacktrace.frames?.map((marco) => ({
            filename: limpiar(marco.filename),
            abs_path: limpiar(marco.abs_path),
            function: marco.function,
            lineno: marco.lineno,
            colno: marco.colno,
            in_app: marco.in_app,
          })),
        },
      })),
    },
  };
}

/** Sentry 11 recoge todo por defecto: aquí se apaga en origen. */
export const OPCIONES_SENTRY = {
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  maxBreadcrumbs: 0,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
  },
  beforeSend: limpiarEvento,
};
