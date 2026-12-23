import { olvidarAnalitica } from "@/features/analitica/analitica";
import { borrarCopiasAgenda } from "./agendaCache";

/**
 * Quita de este navegador lo que pertenece a una sesión: la agenda
 * guardada, los avisos push y el identificador de analítica. Al anular la suscripción, el servicio de push responde 410
 * y el servidor borra el dispositivo en el siguiente envío.
 */
export function limpiarDispositivo(): void {
  borrarCopiasAgenda();
  olvidarAnalitica();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker
      .getRegistration()
      .then((registro) => registro?.pushManager?.getSubscription())
      .then((suscripcion) => suscripcion?.unsubscribe())
      .catch(() => undefined);
  }
}
