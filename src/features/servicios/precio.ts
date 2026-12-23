/**
 * El dominio guarda dinero en centavos enteros (`precio_centavos`). La
 * interfaz captura y muestra pesos colombianos enteros (COP); esta conversión
 * evita decimales flotantes en el almacenamiento.
 */
export const CENTAVOS_POR_PESO = 100;

export function precioCopACentavos(precioCop: number): number {
  return precioCop * CENTAVOS_POR_PESO;
}

export function precioCentavosACop(precioCentavos: number): number {
  return Math.round(precioCentavos / CENTAVOS_POR_PESO);
}

export function formatearPrecioCop(precioCop: number): string {
  const formato = new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  return formato.format(precioCop).replace(/\u00a0/g, " ");
}
