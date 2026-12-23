import { createHash } from "node:crypto";
import { isIP } from "node:net";

/**
 * Extrae la IP del cliente a partir de las cabeceras del proxy. Solo acepta
 * direcciones IPv4/IPv6 válidas; si no hay ninguna usa un marcador compartido
 * para que el límite siga aplicándose (nunca se guarda la IP en claro).
 */
export function obtenerIpCliente(headers: Headers): string {
  const reenviadas = headers.get("x-forwarded-for");
  if (reenviadas) {
    for (const parte of reenviadas.split(",")) {
      const candidata = parte.trim();
      if (candidata && isIP(candidata) !== 0) {
        return candidata;
      }
    }
  }
  const real = headers.get("x-real-ip")?.trim();
  if (real && isIP(real) !== 0) {
    return real;
  }
  return "desconocida";
}

/**
 * Clave anonimizada del límite de intentos: SHA-256 hexadecimal de 64
 * caracteres sobre el slug y la IP. La base de datos exige ese formato y nunca
 * recibe la IP en claro.
 */
export function construirClaveLimite(
  slug: string,
  ip: string,
  ambito: "reservas" | "gestion" = "reservas",
): string {
  return createHash("sha256")
    .update(`turnoya:${ambito}:${slug}:${ip}`)
    .digest("hex");
}
