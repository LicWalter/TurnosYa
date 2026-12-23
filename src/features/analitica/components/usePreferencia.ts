import { useSyncExternalStore } from "react";
import {
  leerPreferencia,
  suscribirPreferencia,
  type PreferenciaAnalitica,
} from "../analitica";

/** `undefined` hasta leer el navegador; `null` si aún no ha respondido. */
export function usePreferencia(
  usuarioId: string,
): PreferenciaAnalitica | null | undefined {
  return useSyncExternalStore(
    suscribirPreferencia,
    () => leerPreferencia(usuarioId),
    () => undefined,
  );
}
