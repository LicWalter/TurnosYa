"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DIAS_PARA_BORRAR } from "@/config/legal";
import { solicitarEliminacionNegocio } from "../eliminacion";

export function EliminarNegocio({
  slug,
  citasFuturas,
}: {
  slug: string;
  citasFuturas: number;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [confirmacion, setConfirmacion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    iniciar(async () => {
      const resultado = await solicitarEliminacionNegocio({ confirmacion });
      if (!resultado.ok) {
        setError(resultado.mensaje);
        return;
      }
      router.replace("/cuenta");
      router.refresh();
    });
  }

  if (!abierto) {
    return (
      <Button
        type="button"
        variant="destructive"
        className="min-h-11 justify-self-start px-4"
        onClick={() => setAbierto(true)}
      >
        Eliminar mi negocio
      </Button>
    );
  }
  return (
    <form onSubmit={enviar} className="grid gap-3">
      <ul className="grid list-disc gap-1 pl-5 text-sm">
        <li>Tu página de reservas y el panel se cierran de inmediato.</li>
        <li>
          {citasFuturas === 0
            ? "No tienes citas futuras por cancelar."
            : `Se cancelan ${citasFuturas === 1 ? "1 cita futura" : `${citasFuturas} citas futuras`}. TurnoYa no les avisa a tus clientes: escríbeles tú.`}
        </li>
        <li>
          En {DIAS_PARA_BORRAR} días se borran el negocio y tu cuenta. Hasta
          entonces puedes entrar y conservarlo.
        </li>
      </ul>
      <Label htmlFor="confirmar-eliminacion">
        Escribe {slug} para confirmar
      </Label>
      <Input
        id="confirmar-eliminacion"
        value={confirmacion}
        onChange={(evento) => setConfirmacion(evento.target.value)}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        className="min-h-11 text-base md:text-base"
      />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant="destructive"
          className="min-h-11 px-4"
          disabled={pendiente}
        >
          {pendiente ? "Eliminando…" : "Eliminar mi negocio"}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 px-4"
          disabled={pendiente}
          onClick={() => setAbierto(false)}
        >
          No eliminar
        </Button>
      </div>
    </form>
  );
}
