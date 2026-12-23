/**
 * Enlace opaco con el que el cliente gestiona su cita. Usa `APP_URL` como base;
 * sin una URL http(s) válida devuelve `null` y el mensaje sale sin enlace.
 */
export function construirEnlaceGestion(
  slug: string,
  token: string,
): string | null {
  const base = process.env.APP_URL?.trim();
  if (!base) {
    return null;
  }
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }
    return new URL(
      `/${encodeURIComponent(slug)}/cita/${encodeURIComponent(token)}`,
      url,
    ).toString();
  } catch {
    return null;
  }
}
