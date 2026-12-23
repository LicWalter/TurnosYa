"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { conservarNegocio } from "../eliminacion";

export function ConservarNegocio() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  return (
    <div className="grid gap-2">
      <Button
        type="button"
        className="min-h-11 justify-self-start px-4"
        disabled={pendiente}
        onClick={() =>
          iniciar(async () => {
            const resultado = await conservarNegocio();
            if (!resultado.ok) {
              setError(resultado.mensaje);
              return;
            }
            router.replace("/agenda");
            router.refresh();
          })
        }
      >
        {pendiente ? "Guardando…" : "Conservar mi negocio"}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
