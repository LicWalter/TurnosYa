"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { AceptacionPago } from "@/lib/pagos";

const URL_WIDGET = "https://checkout.wompi.co/widget.js";

interface Props {
  plan: "basico" | "pro";
  etiquetaBoton: string;
  llavePublica: string;
  aceptacion: AceptacionPago;
  /** Tokens simulados; solo llegan con `PAGOS_MODO_PRUEBA`. */
  tokensPrueba: { aprobado: string; rechazado: string } | null;
}

/**
 * El widget de Wompi captura la tarjeta en su propio dominio y envía este
 * formulario con `payment_source_token`. Se carga cuando hay aceptación.
 */
export function FormularioTarjeta({
  plan,
  etiquetaBoton,
  llavePublica,
  aceptacion,
  tokensPrueba,
}: Props) {
  const contenedor = useRef<HTMLFormElement>(null);
  const [terminos, setTerminos] = useState(false);
  const [datos, setDatos] = useState(false);
  const [falla, setFalla] = useState(false);
  const listo = terminos && datos;
  const simulado = tokensPrueba !== null;

  useEffect(() => {
    const formulario = contenedor.current;
    if (!listo || simulado || !formulario) {
      return;
    }
    const script = document.createElement("script");
    script.src = URL_WIDGET;
    script.dataset.render = "button";
    script.dataset.widgetOperation = "tokenize";
    script.dataset.publicKey = llavePublica;
    script.onerror = () => setFalla(true);
    formulario.appendChild(script);
    return () => {
      script.remove();
      formulario.querySelectorAll("button").forEach((b) => b.remove());
    };
  }, [listo, simulado, llavePublica]);

  return (
    <div className="grid gap-3">
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-5 shrink-0"
          checked={terminos}
          onChange={(evento) => setTerminos(evento.target.checked)}
        />
        <span>
          Acepto el{" "}
          <a
            className="underline underline-offset-4"
            href={aceptacion.terminos.enlace}
            target="_blank"
            rel="noreferrer"
          >
            reglamento de Wompi
          </a>
          , que procesa el pago.
        </span>
      </label>
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-5 shrink-0"
          checked={datos}
          onChange={(evento) => setDatos(evento.target.checked)}
        />
        <span>
          Autorizo a Wompi a{" "}
          <a
            className="underline underline-offset-4"
            href={aceptacion.datos.enlace}
            target="_blank"
            rel="noreferrer"
          >
            tratar mis datos personales
          </a>
          .
        </span>
      </label>
      {listo ? null : (
        <p className="text-sm text-muted-foreground">
          Marca las dos casillas para agregar la tarjeta.
        </p>
      )}
      {falla ? (
        <p role="alert" className="text-sm text-destructive">
          No pudimos abrir el formulario de Wompi. Revisa tu conexión y recarga
          la página.
        </p>
      ) : null}
      <form
        key={listo ? "listo" : "pendiente"}
        ref={contenedor}
        method="POST"
        action="/api/suscripcion/tarjeta"
        aria-label={etiquetaBoton}
      >
        <input type="hidden" name="plan" value={plan} />
        <input
          type="hidden"
          name="aceptaTerminos"
          value={aceptacion.terminos.token}
        />
        <input
          type="hidden"
          name="aceptaDatos"
          value={aceptacion.datos.token}
        />
        {listo && tokensPrueba ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              name="payment_source_token"
              value={tokensPrueba.aprobado}
              className="min-h-11 px-4"
            >
              Simular tarjeta aprobada
            </Button>
            <Button
              type="submit"
              variant="outline"
              name="payment_source_token"
              value={tokensPrueba.rechazado}
              className="min-h-11 px-4"
            >
              Simular tarjeta rechazada
            </Button>
          </div>
        ) : null}
      </form>
    </div>
  );
}
