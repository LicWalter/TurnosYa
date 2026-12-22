"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { guardarColorMarca, type ResultadoMarca } from "../ajustes";
import { COLOR_MARCA_POR_DEFECTO } from "../marca";

export function MarcaFormulario({ color }: { color: string | null }) {
  const [valor, setValor] = useState(color ?? COLOR_MARCA_POR_DEFECTO);
  const [resultado, setResultado] = useState<ResultadoMarca | null>(null);
  const [pendiente, iniciar] = useTransition();

  function guardar(nuevo: string | null) {
    iniciar(async () => {
      const respuesta = await guardarColorMarca({ color: nuevo });
      setResultado(respuesta);
      if (respuesta.ok && nuevo === null) {
        setValor(COLOR_MARCA_POR_DEFECTO);
      }
    });
  }

  return (
    <div className="grid gap-3">
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input
          type="color"
          value={valor}
          onChange={(evento) => setValor(evento.target.value)}
          className="h-11 w-16 rounded border border-border bg-background"
        />
        Color de los botones en tu página pública
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          className="min-h-11"
          disabled={pendiente}
          onClick={() => guardar(valor)}
        >
          {pendiente ? "Guardando…" : "Guardar color"}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={pendiente}
          onClick={() => guardar(null)}
        >
          Usar el color de TurnoYa
        </Button>
      </div>
      {resultado ? (
        <p
          role={resultado.ok ? "status" : "alert"}
          className={resultado.ok ? "text-sm" : "text-sm text-destructive"}
        >
          {resultado.ok ? "Color guardado." : resultado.mensaje}
        </p>
      ) : null}
    </div>
  );
}
