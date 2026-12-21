/**
 * Normalización de teléfonos colombianos al formato E.164 (`+57` + 10 dígitos).
 *
 * Acepta el número nacional de 10 dígitos, con o sin prefijo `57`/`+57`, y
 * separadores habituales (espacios, guiones, puntos y paréntesis). No usa la
 * zona horaria ni el navegador; es una función pura y reutilizable en cliente
 * y servidor.
 */
export function normalizarTelefonoColombiano(valor: string): string | null {
  if (typeof valor !== "string") {
    return null;
  }
  const compacto = valor.trim().replace(/[\s().-]/g, "");
  let nacional: string;
  if (/^\+57\d{10}$/.test(compacto)) {
    nacional = compacto.slice(3);
  } else if (/^57\d{10}$/.test(compacto)) {
    nacional = compacto.slice(2);
  } else if (/^\d{10}$/.test(compacto)) {
    nacional = compacto;
  } else {
    return null;
  }
  return `+57${nacional}`;
}
