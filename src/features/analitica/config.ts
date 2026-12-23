import type { ConfigAnalitica } from "./analitica";

/** Configuración de servidor; `null` si PostHog no está configurado. */
export function obtenerConfigAnalitica(
  usuarioId: string,
): ConfigAnalitica | null {
  const clave = process.env.POSTHOG_KEY?.trim();
  return clave
    ? {
        usuarioId,
        clave,
        host: process.env.POSTHOG_HOST?.trim() || "https://us.i.posthog.com",
      }
    : null;
}
