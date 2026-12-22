"use client";

import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { activarPush, desactivarPush } from "../push-actions";

type Estado =
  "cargando" | "no_compatible" | "bloqueado" | "inactivo" | "activo";

async function consultarEstado(): Promise<Estado> {
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window) ||
    // `next dev` no registra el service worker.
    process.env.NODE_ENV !== "production"
  ) {
    return "no_compatible";
  }
  if (Notification.permission === "denied") {
    return "bloqueado";
  }
  const registro = await navigator.serviceWorker.ready;
  return (await registro.pushManager.getSubscription()) ? "activo" : "inactivo";
}

const TEXTOS: Record<Estado, string> = {
  cargando: "Comprobando este dispositivo…",
  no_compatible:
    "Este navegador no puede recibir avisos. En iPhone, agrega TurnoYa a la pantalla de inicio y ábrela desde ahí.",
  bloqueado:
    "Los avisos están bloqueados. Permítelos en los ajustes del navegador para este sitio y vuelve a cargar la página.",
  inactivo:
    "Recibe un aviso en este dispositivo cuando un cliente reserve, cancele o cambie su cita.",
  activo:
    "Activados en este dispositivo. Pueden tardar unos minutos en llegar. Se desactivan al cerrar sesión.",
};

/** El permiso se pide solo al tocar el botón. */
export function AvisosPush({ clavePublica }: { clavePublica: string }) {
  const [estado, setEstado] = useState<Estado>("cargando");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  useEffect(() => {
    consultarEstado().then(setEstado, () => setEstado("no_compatible"));
  }, []);

  async function activar() {
    if ((await Notification.requestPermission()) !== "granted") {
      setEstado(await consultarEstado());
      return;
    }
    const { pushManager } = await navigator.serviceWorker.ready;
    // Una suscripción anterior pudo crearse con otra clave.
    await (await pushManager.getSubscription())?.unsubscribe();
    const suscripcion = await pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: clavePublica,
    });
    const resultado = await activarPush(suscripcion.toJSON());
    if (!resultado.ok) {
      await suscripcion.unsubscribe();
      setError(resultado.mensaje);
      return;
    }
    setEstado("activo");
  }

  async function desactivar() {
    const { pushManager } = await navigator.serviceWorker.ready;
    const suscripcion = await pushManager.getSubscription();
    if (suscripcion) {
      await suscripcion.unsubscribe();
      await desactivarPush(suscripcion.endpoint);
    }
    setEstado("inactivo");
  }

  function ejecutar(accion: () => Promise<void>) {
    setError(null);
    iniciar(async () => {
      try {
        await accion();
      } catch {
        setError("No pudimos cambiar los avisos. Inténtalo de nuevo.");
      }
    });
  }

  return (
    <div className="grid justify-items-start gap-3">
      <p role="status" className="text-sm text-muted-foreground">
        {TEXTOS[estado]}
      </p>
      {estado === "inactivo" ? (
        <Button
          type="button"
          className="min-h-11"
          disabled={pendiente}
          onClick={() => ejecutar(activar)}
        >
          {pendiente ? "Activando…" : "Activar avisos"}
        </Button>
      ) : null}
      {estado === "activo" ? (
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={pendiente}
          onClick={() => ejecutar(desactivar)}
        >
          {pendiente ? "Desactivando…" : "Desactivar avisos"}
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
