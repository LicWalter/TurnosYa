"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { cancelarPlan, empezarPrueba, type ResultadoPlan } from "../actions";

function useAccion() {
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  return {
    error,
    pendiente,
    ejecutar: (accion: () => Promise<ResultadoPlan>) =>
      iniciar(async () => {
        const resultado = await accion();
        setError(resultado.ok ? null : resultado.mensaje);
      }),
  };
}

export function BotonPrueba({
  plan,
  etiqueta,
}: {
  plan: "basico" | "pro";
  etiqueta: string;
}) {
  const { error, pendiente, ejecutar } = useAccion();
  return (
    <div className="grid gap-2">
      <Button
        type="button"
        className="min-h-11 justify-self-start px-4"
        disabled={pendiente}
        onClick={() => ejecutar(() => empezarPrueba(plan))}
      >
        {pendiente ? "Activando…" : `Probar ${etiqueta} 14 días gratis`}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function CancelarPlan({ hasta }: { hasta: string }) {
  const { error, pendiente, ejecutar } = useAccion();
  const [confirmando, setConfirmando] = useState(false);
  if (!confirmando) {
    return (
      <Button
        type="button"
        variant="outline"
        className="min-h-11 justify-self-start px-4"
        onClick={() => setConfirmando(true)}
      >
        Cancelar suscripción
      </Button>
    );
  }
  return (
    <div className="grid gap-3 rounded-lg border border-border p-3">
      <p className="text-sm">
        No haremos más cobros y olvidaremos tu tarjeta. {hasta} Después pasas a
        Gratis, sin perder tus datos.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="destructive"
          className="min-h-11 px-4"
          disabled={pendiente}
          onClick={() => ejecutar(cancelarPlan)}
        >
          {pendiente ? "Cancelando…" : "Sí, cancelar"}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 px-4"
          onClick={() => setConfirmando(false)}
        >
          Mantener mi plan
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
