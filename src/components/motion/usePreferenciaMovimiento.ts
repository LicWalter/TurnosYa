"use client";

import { useSyncExternalStore } from "react";

export type PreferenciaMovimiento = "inicial" | "reducida" | "completa";

const CONSULTA = "(prefers-reduced-motion: reduce)";

function suscribir(alCambiar: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => undefined;
  }
  const consulta = window.matchMedia(CONSULTA);
  consulta.addEventListener("change", alCambiar);
  return () => consulta.removeEventListener("change", alCambiar);
}

function leerPreferencia(): PreferenciaMovimiento {
  if (typeof window === "undefined" || !window.matchMedia) {
    return "completa";
  }
  return window.matchMedia(CONSULTA).matches ? "reducida" : "completa";
}

function leerPreferenciaServidor(): PreferenciaMovimiento {
  return "inicial";
}

/**
 * Lee `prefers-reduced-motion` en el cliente con `useSyncExternalStore`.
 * En el HTML del servidor devuelve "inicial" y se actualiza justo tras
 * hidratar sin provocar errores de hidratación.
 */
export function usePreferenciaMovimiento(): PreferenciaMovimiento {
  return useSyncExternalStore(
    suscribir,
    leerPreferencia,
    leerPreferenciaServidor,
  );
}
