"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type UseFormSetError } from "react-hook-form";
import { crearTramo } from "@/features/horarios/actions";
import {
  esquemaTramoFormulario,
  type EntradaTramoFormulario,
} from "@/features/horarios/schemas";
import type { ResultadoTramo, TramoHorario } from "@/features/horarios/types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface TramoFormularioProps {
  miembroId: string;
  diaSemana: number;
  onGuardado: (tramo: TramoHorario) => void;
  onCancelar: () => void;
}

function aplicarErrores(
  resultado: Extract<ResultadoTramo, { ok: false }>,
  setError: UseFormSetError<EntradaTramoFormulario>,
): void {
  if (!resultado.campos) {
    return;
  }
  for (const campo of ["horaInicio", "horaFin"] as const) {
    const mensaje = resultado.campos[campo];
    if (mensaje) {
      setError(campo, { message: mensaje });
    }
  }
}

export function TramoFormulario({
  miembroId,
  diaSemana,
  onGuardado,
  onCancelar,
}: TramoFormularioProps) {
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);

  const form = useForm<EntradaTramoFormulario>({
    resolver: zodResolver(esquemaTramoFormulario),
    defaultValues: { horaInicio: "09:00", horaFin: "17:00" },
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const onSubmit = handleSubmit(async (valores) => {
    setErrorGeneral(null);
    const resultado = await crearTramo({
      miembroId,
      diaSemana,
      horaInicio: valores.horaInicio,
      horaFin: valores.horaFin,
    });

    if (!resultado.ok) {
      setErrorGeneral(resultado.mensaje);
      aplicarErrores(resultado, setError);
      return;
    }

    onGuardado(resultado.tramo);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 px-4 pb-4">
      {errorGeneral ? (
        <Alert variant="destructive">
          <AlertTitle>No pudimos guardar el tramo</AlertTitle>
          <AlertDescription>{errorGeneral}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-2">
        <Label htmlFor="tramo-hora-inicio">Hora de inicio</Label>
        <Input
          id="tramo-hora-inicio"
          type="time"
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.horaInicio ? true : undefined}
          aria-describedby={
            errors.horaInicio ? "tramo-hora-inicio-error" : undefined
          }
          {...register("horaInicio")}
        />
        {errors.horaInicio?.message ? (
          <p
            id="tramo-hora-inicio-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.horaInicio.message}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="tramo-hora-fin">Hora de fin</Label>
        <Input
          id="tramo-hora-fin"
          type="time"
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.horaFin ? true : undefined}
          aria-describedby={
            errors.horaFin ? "tramo-hora-fin-error" : "tramo-hora-ayuda"
          }
          {...register("horaFin")}
        />
        <p id="tramo-hora-ayuda" className="text-xs text-muted-foreground">
          Horas en hora local de Colombia (UTC-5). La hora de fin debe ser
          posterior a la de inicio y el tramo no puede cruzarse con otro del
          mismo día.
        </p>
        {errors.horaFin?.message ? (
          <p
            id="tramo-hora-fin-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.horaFin.message}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2 pt-1 sm:grid-cols-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 w-full"
          onClick={onCancelar}
          disabled={isSubmitting}
        >
          Cancelar
        </Button>
        <Button
          type="submit"
          className="min-h-11 w-full"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Agregando." : "Agregar tramo"}
        </Button>
      </div>
    </form>
  );
}
