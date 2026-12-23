"use client";

import { guardarPreferencia, olvidarAnalitica } from "../analitica";
import { usePreferencia } from "./usePreferencia";

export function PermisoAnalitica({ usuarioId }: { usuarioId: string }) {
  const preferencia = usePreferencia(usuarioId);
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input
        type="checkbox"
        className="size-5 shrink-0"
        checked={preferencia === "si"}
        disabled={preferencia === undefined}
        onChange={(evento) => {
          guardarPreferencia(usuarioId, evento.target.checked ? "si" : "no");
          if (!evento.target.checked) {
            olvidarAnalitica();
          }
        }}
      />
      Contar qué secciones uso, sin mi nombre ni datos de mis clientes
    </label>
  );
}
