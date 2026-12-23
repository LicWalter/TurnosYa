"use client";

import dynamic from "next/dynamic";

/** Carga el gráfico en su propio fragmento, sin retrasar las cifras. */
export const GraficoBarrasDiferido = dynamic(
  () => import("./GraficoBarras").then((modulo) => modulo.GraficoBarras),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="h-60 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"
      >
        <span className="sr-only">Cargando gráfico…</span>
      </div>
    ),
  },
);
