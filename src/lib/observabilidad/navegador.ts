import * as Sentry from "@sentry/nextjs";
import { OPCIONES_SENTRY } from "./limpiar";

const INTEGRACIONES = new Set([
  "EventFilters",
  "FunctionToString",
  "BrowserApiErrors",
  "GlobalHandlers",
  "LinkedErrors",
  "Dedupe",
]);

/** Solo errores: sin sesiones, trazas ni grabación de pantalla. */
export function iniciarSentryNavegador(): void {
  if (Sentry.getClient()) {
    return;
  }
  Sentry.init({
    ...OPCIONES_SENTRY,
    integrations: (porDefecto) =>
      porDefecto.filter(({ name }) => INTEGRACIONES.has(name)),
  });
}

export function enviarErrorNavegador(error: unknown): void {
  iniciarSentryNavegador();
  Sentry.captureException(error);
}
