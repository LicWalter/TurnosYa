"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type UseFormSetError } from "react-hook-form";
import { crearBloqueo } from "@/features/horarios/actions";
import {
  BLOQUEO_MOTIVO_MAX,
  esquemaBloqueoFormulario,
  type EntradaBloqueoFormulario,
} from "@/features/horarios/schemas";
import type {
  BloqueoHorario,
  ResultadoBloqueo,
} from "@/features/horarios/types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface BloqueoFormularioProps {
  miembroId: string;
  onGuardado: (bloqueo: BloqueoHorario) => void;
  onCancelar: () => void;
}

function aplicarErrores(
  resultado: Extract<ResultadoBloqueo, { ok: false }>,
  setError: UseFormSetError<EntradaBloqueoFormulario>,
): void {
  if (!resultado.campos) {
    return;
  }
  for (const campo of ["inicioLocal", "finLocal", "motivo"] as const) {
    const mensaje = resultado.campos[campo];
    if (mensaje) {
      setError(campo, { message: mensaje });
    }
  }
}

export function BloqueoFormulario({
  miembroId,
  onGuardado,
  onCancelar,
}: BloqueoFormularioProps) {
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);

  const form = useForm<EntradaBloqueoFormulario>({
    resolver: zodResolver(esquemaBloqueoFormulario),
    defaultValues: { inicioLocal: "", finLocal: "", motivo: "" },
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const onSubmit = handleSubmit(async (valores) => {
    setErrorGeneral(null);
    const resultado = await crearBloqueo({
      miembroId,
      inicioLocal: valores.inicioLocal,
      finLocal: valores.finLocal,
      motivo: valores.motivo,
    });

    if (!resultado.ok) {
      setErrorGeneral(resultado.mensaje);
      aplicarErrores(resultado, setError);
      return;
    }

    onGuardado(resultado.bloqueo);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 px-4 pb-4">
      {errorGeneral ? (
        <Alert variant="destructive">
          <AlertTitle>No pudimos guardar el bloqueo</AlertTitle>
          <AlertDescription>{errorGeneral}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-2">
        <Label htmlFor="bloqueo-inicio">Inicio del bloqueo</Label>
        <Input
          id="bloqueo-inicio"
          type="datetime-local"
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.inicioLocal ? true : undefined}
          aria-describedby={
            errors.inicioLocal ? "bloqueo-inicio-error" : "bloqueo-ayuda"
          }
          {...register("inicioLocal")}
        />
        {errors.inicioLocal?.message ? (
          <p
            id="bloqueo-inicio-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.inicioLocal.message}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="bloqueo-fin">Fin del bloqueo</Label>
        <Input
          id="bloqueo-fin"
          type="datetime-local"
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.finLocal ? true : undefined}
          aria-describedby={
            errors.finLocal ? "bloqueo-fin-error" : "bloqueo-ayuda"
          }
          {...register("finLocal")}
        />
        <p id="bloqueo-ayuda" className="text-xs text-muted-foreground">
          Fechas y horas en hora local de Colombia (UTC-5). Se guardan como
          instantes UTC y se muestran de nuevo en hora de Colombia.
        </p>
        {errors.finLocal?.message ? (
          <p
            id="bloqueo-fin-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.finLocal.message}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="bloqueo-motivo">Motivo (opcional)</Label>
        <Input
          id="bloqueo-motivo"
          type="text"
          autoComplete="off"
          maxLength={BLOQUEO_MOTIVO_MAX}
          placeholder="Ej.: Almuerzo, capacitación"
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.motivo ? true : undefined}
          aria-describedby={errors.motivo ? "bloqueo-motivo-error" : undefined}
          {...register("motivo")}
        />
        {errors.motivo?.message ? (
          <p
            id="bloqueo-motivo-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.motivo.message}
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
          {isSubmitting ? "Agregando." : "Agregar bloqueo"}
        </Button>
      </div>
    </form>
  );
}
