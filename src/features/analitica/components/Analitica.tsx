"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  capturar,
  guardarPreferencia,
  type ConfigAnalitica,
} from "../analitica";
import { usePreferencia } from "./usePreferencia";

/** Pregunta una vez y, si el dueño acepta, registra la sección que abre. */
export function Analitica({ usuarioId, clave, host }: ConfigAnalitica) {
  const preferencia = usePreferencia(usuarioId);
  // Solo el primer tramo: el resto puede identificar a un cliente.
  const seccion = usePathname().split("/")[1] ?? "";

  useEffect(() => {
    if (preferencia === "si") {
      void capturar({ usuarioId, clave, host }, "seccion_vista", { seccion });
    }
  }, [preferencia, seccion, usuarioId, clave, host]);

  if (preferencia !== null) {
    return null;
  }
  return (
    <section
      aria-labelledby="pregunta-analitica"
      className="mb-5 grid gap-3 rounded-xl border border-border bg-background p-4 text-sm"
    >
      <div className="grid gap-1">
        <h2 id="pregunta-analitica" className="font-semibold">
          ¿Nos ayudas a mejorar TurnoYa?
        </h2>
        <p className="text-muted-foreground">
          Con tu permiso contamos qué secciones se usan. Sin tu nombre ni datos
          de tus clientes. Puedes cambiarlo en Ajustes.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 px-4"
          onClick={() => guardarPreferencia(usuarioId, "si")}
        >
          Sí, acepto
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 px-4"
          onClick={() => guardarPreferencia(usuarioId, "no")}
        >
          No, gracias
        </Button>
      </div>
    </section>
  );
}
