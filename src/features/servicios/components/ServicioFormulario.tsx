"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type UseFormSetError } from "react-hook-form";
import {
  actualizarServicio,
  crearServicio,
} from "@/features/servicios/actions";
import { precioCentavosACop } from "@/features/servicios/precio";
import {
  esquemaServicio,
  type EntradaServicio,
} from "@/features/servicios/schemas";
import type { ResultadoServicio, Servicio } from "@/features/servicios/types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ServicioFormularioProps {
  servicio: Servicio | null;
  onGuardado: (servicio: Servicio, esNuevo: boolean) => void;
  onCancelar: () => void;
}

function aplicarErrores(
  resultado: Extract<ResultadoServicio, { ok: false }>,
  setError: UseFormSetError<EntradaServicio>,
): void {
  if (!resultado.campos) {
    return;
  }
  for (const campo of ["nombre", "duracionMin", "precioCop"] as const) {
    const mensaje = resultado.campos[campo];
    if (mensaje) {
      setError(campo, { message: mensaje });
    }
  }
}

export function ServicioFormulario({
  servicio,
  onGuardado,
  onCancelar,
}: ServicioFormularioProps) {
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);

  const form = useForm<EntradaServicio>({
    resolver: zodResolver(esquemaServicio),
    defaultValues: servicio
      ? {
          nombre: servicio.nombre,
          duracionMin: servicio.duracionMin,
          precioCop: precioCentavosACop(servicio.precioCentavos),
        }
      : { nombre: "", duracionMin: 30, precioCop: 0 },
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const onSubmit = handleSubmit(async (valores) => {
    setErrorGeneral(null);
    const resultado = servicio
      ? await actualizarServicio({ ...valores, id: servicio.id })
      : await crearServicio(valores);

    if (!resultado.ok) {
      setErrorGeneral(resultado.mensaje);
      aplicarErrores(resultado, setError);
      return;
    }

    onGuardado(resultado.servicio, servicio === null);
  });

  const idBase = servicio ? `servicio-${servicio.id}` : "servicio-nuevo";

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 px-4 pb-4">
      {errorGeneral ? (
        <Alert variant="destructive">
          <AlertTitle>No pudimos guardar el servicio</AlertTitle>
          <AlertDescription>{errorGeneral}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-2">
        <Label htmlFor={`${idBase}-nombre`}>Nombre del servicio</Label>
        <Input
          id={`${idBase}-nombre`}
          type="text"
          autoComplete="off"
          maxLength={80}
          placeholder="Ej.: Corte de cabello"
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.nombre ? true : undefined}
          aria-describedby={
            errors.nombre ? `${idBase}-nombre-error` : undefined
          }
          {...register("nombre")}
        />
        {errors.nombre?.message ? (
          <p
            id={`${idBase}-nombre-error`}
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.nombre.message}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor={`${idBase}-duracion`}>Duración (minutos)</Label>
        <Input
          id={`${idBase}-duracion`}
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.duracionMin ? true : undefined}
          aria-describedby={
            errors.duracionMin
              ? `${idBase}-duracion-error`
              : `${idBase}-duracion-ayuda`
          }
          {...register("duracionMin", { valueAsNumber: true })}
        />
        <p
          id={`${idBase}-duracion-ayuda`}
          className="text-xs text-muted-foreground"
        >
          Cuánto dura el servicio en minutos. Debe ser mayor que 0.
        </p>
        {errors.duracionMin?.message ? (
          <p
            id={`${idBase}-duracion-error`}
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.duracionMin.message}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor={`${idBase}-precio`}>Precio (COP)</Label>
        <Input
          id={`${idBase}-precio`}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.precioCop ? true : undefined}
          aria-describedby={
            errors.precioCop
              ? `${idBase}-precio-error`
              : `${idBase}-precio-ayuda`
          }
          {...register("precioCop", { valueAsNumber: true })}
        />
        <p
          id={`${idBase}-precio-ayuda`}
          className="text-xs text-muted-foreground"
        >
          Escribe el valor en pesos colombianos, sin decimales. Puede ser 0.
        </p>
        {errors.precioCop?.message ? (
          <p
            id={`${idBase}-precio-error`}
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.precioCop.message}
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
          {isSubmitting
            ? "Guardando."
            : servicio
              ? "Guardar cambios"
              : "Crear servicio"}
        </Button>
      </div>
    </form>
  );
}
