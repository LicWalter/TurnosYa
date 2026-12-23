import { normalizarTelefonoColombiano } from "@/lib/telefono";
import { BUSQUEDA_CLIENTE_MAX } from "./schemas";

export interface CriterioBusquedaClientes {
  /** Texto normalizado que se muestra al usuario. */
  texto: string;
  /** Patrón LIKE para `customers.nombre`, o `null` si no hay búsqueda. */
  patronNombre: string | null;
  /** Patrón LIKE para `customers.telefono`, o `null` si no aplica. */
  patronTelefono: string | null;
}

/** Escapa comodines y la barra inversa para usarlos como texto literal en LIKE. */
function escaparLike(valor: string): string {
  return valor.replace(/[\\%_]/g, "\\$&");
}

/**
 * Construye el criterio de búsqueda de clientes por nombre o teléfono.
 *
 * - El nombre se busca sin distinguir mayúsculas con coincidencia parcial.
 * - Si el texto está formado solo por caracteres de teléfono, se normaliza a
 *   E.164 colombiano cuando es un número completo; si es parcial, se buscan
 *   los dígitos dentro del teléfono guardado. Con menos de 3 dígitos no se
 *   busca por teléfono para evitar coincidencias demasiado amplias.
 */
export function construirCriterioBusquedaClientes(
  entrada: string | null | undefined,
): CriterioBusquedaClientes {
  const texto = (entrada ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, BUSQUEDA_CLIENTE_MAX);
  if (!texto) {
    return { texto: "", patronNombre: null, patronTelefono: null };
  }

  const patronNombre = `%${escaparLike(texto)}%`;
  let patronTelefono: string | null = null;

  if (/^[+\d\s().-]+$/.test(texto)) {
    const telefono = normalizarTelefonoColombiano(texto);
    if (telefono) {
      patronTelefono = `%${telefono}%`;
    } else {
      const digitos = texto.replace(/\D/g, "");
      if (digitos.length >= 3) {
        patronTelefono = `%${digitos}%`;
      }
    }
  }

  return { texto, patronNombre, patronTelefono };
}
