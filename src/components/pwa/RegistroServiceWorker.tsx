"use client";

import { useEffect } from "react";

/** Registra `public/sw.js` desde el panel. Solo en producción. */
export function RegistroServiceWorker() {
  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then(() => navigator.serviceWorker.ready)
      .then((registro) => registro.active?.postMessage("actualizar-offline"))
      .catch(() => undefined);
  }, []);
  return null;
}
