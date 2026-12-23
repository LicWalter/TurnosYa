"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { marcarNovedadesVistas } from "../actions";
import type { NovedadCita } from "../queries";

export function Novedades({ novedades }: { novedades: NovedadCita[] }) {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState(false);

  if (novedades.length === 0) {
    return null;
  }
  return (
    <section
      aria-labelledby="novedades-titulo"
      className="mb-4 rounded-xl border border-border bg-background p-4"
    >
      <h2 id="novedades-titulo" className="text-base font-semibold">
        Cambios de tus clientes
      </h2>
      <ul className="mt-2 flex flex-col gap-2 text-sm">
        {novedades.map((novedad) => (
          <li key={novedad.id} className="break-words">
            {novedad.texto}
          </li>
        ))}
      </ul>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          No pudimos guardar el cambio. Inténtalo de nuevo.
        </p>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className="mt-3 min-h-11"
        disabled={pendiente}
        onClick={() =>
          iniciar(async () => {
            const { ok } = await marcarNovedadesVistas(
              novedades.map((novedad) => novedad.id),
            );
            setError(!ok);
          })
        }
      >
        {pendiente ? "Guardando…" : "Marcar como vistos"}
      </Button>
    </section>
  );
}
