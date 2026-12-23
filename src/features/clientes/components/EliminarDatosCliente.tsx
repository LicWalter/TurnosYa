"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { eliminarDatosCliente } from "../actions";

export function EliminarDatosCliente({ clienteId }: { clienteId: string }) {
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  return (
    <section
      aria-labelledby="titulo-eliminar-datos"
      className="grid gap-3 rounded-xl border border-border bg-background p-4"
    >
      <h2 id="titulo-eliminar-datos" className="text-base font-semibold">
        Eliminar los datos de este cliente
      </h2>
      <p className="text-sm text-muted-foreground">
        Úsalo si te lo pide. Se borran su nombre, teléfono, correo y tus notas;
        sus citas quedan sin nombre para no alterar tus cuentas. No se puede
        deshacer.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {confirmando ? (
          <>
            <Button
              type="button"
              variant="destructive"
              className="min-h-11 px-4"
              disabled={pendiente}
              onClick={() =>
                iniciar(async () => {
                  const resultado = await eliminarDatosCliente(clienteId);
                  setError(resultado.ok ? null : resultado.mensaje);
                  setConfirmando(false);
                })
              }
            >
              {pendiente ? "Eliminando…" : "Sí, eliminar para siempre"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 px-4"
              disabled={pendiente}
              onClick={() => setConfirmando(false)}
            >
              No eliminar
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="destructive"
            className="min-h-11 px-4"
            onClick={() => setConfirmando(true)}
          >
            Eliminar datos
          </Button>
        )}
      </div>
    </section>
  );
}
