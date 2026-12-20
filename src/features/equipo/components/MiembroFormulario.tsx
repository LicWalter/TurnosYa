"use client";

import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, type UseFormSetError } from "react-hook-form";
import { actualizarMiembro } from "@/features/equipo/actions";
import {
  esquemaActualizacionMiembro,
  type EntradaActualizacionMiembro,
} from "@/features/equipo/schemas";
import type {
  MiembroEquipo,
  ResultadoActualizacion,
  ServicioEquipo,
} from "@/features/equipo/types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

interface MiembroFormularioProps {
  miembro: MiembroEquipo;
  servicios: readonly ServicioEquipo[];
  onGuardado: (miembro: MiembroEquipo) => void;
  onCancelar: () => void;
}

function aplicarErrores(
  resultado: Extract<ResultadoActualizacion, { ok: false }>,
  setError: UseFormSetError<EntradaActualizacionMiembro>,
): void {
  if (!resultado.campos) {
    return;
  }
  for (const campo of [
    "nombre",
    "activo",
    "esAtendible",
    "serviceIds",
  ] as const) {
    const mensaje = resultado.campos[campo];
    if (mensaje) {
      setError(campo, { message: mensaje });
    }
  }
}

export function MiembroFormulario({
  miembro,
  servicios,
  onGuardado,
  onCancelar,
}: MiembroFormularioProps) {
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const esDueno = miembro.rol === "owner";

  const form = useForm<EntradaActualizacionMiembro>({
    resolver: zodResolver(esquemaActualizacionMiembro),
    defaultValues: {
      id: miembro.id,
      nombre: miembro.nombre,
      activo: miembro.activo,
      esAtendible: miembro.esAtendible,
      serviceIds: miembro.servicioIds,
    },
  });

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const onSubmit = handleSubmit(async (valores) => {
    setErrorGeneral(null);
    const resultado = await actualizarMiembro({
      ...valores,
      id: miembro.id,
      activo: esDueno ? true : valores.activo,
    });

    if (!resultado.ok) {
      setErrorGeneral(resultado.mensaje);
      aplicarErrores(resultado, setError);
      return;
    }

    onGuardado(resultado.miembro);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 px-4 pb-4">
      {errorGeneral ? (
        <Alert variant="destructive">
          <AlertTitle>No pudimos guardar los cambios</AlertTitle>
          <AlertDescription>{errorGeneral}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-2">
        <Label htmlFor="miembro-nombre">Nombre</Label>
        <Input
          id="miembro-nombre"
          type="text"
          autoComplete="off"
          maxLength={80}
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.nombre ? true : undefined}
          aria-describedby={errors.nombre ? "miembro-nombre-error" : undefined}
          {...register("nombre")}
        />
        {errors.nombre?.message ? (
          <p
            id="miembro-nombre-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.nombre.message}
          </p>
        ) : null}
      </div>

      {esDueno ? (
        <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          El dueño siempre permanece activo; puedes desmarcar “Atiende citas”
          para liberar el cupo de profesional si tu plan lo requiere.
        </p>
      ) : (
        <div className="grid gap-1">
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
            <span className="min-w-0 text-sm">
              <span className="font-medium">Miembro activo</span>
              <span className="block text-xs text-muted-foreground">
                Si lo desactivas, no podrá entrar al panel ni ocupará cupo.
              </span>
            </span>
            <Controller
              control={control}
              name="activo"
              render={({ field }) => (
                <Switch
                  aria-label="Miembro activo"
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  disabled={isSubmitting}
                  className="after:-inset-x-3.5 after:-inset-y-3.5"
                />
              )}
            />
          </label>
          {errors.activo?.message ? (
            <p className="text-sm text-destructive" role="alert">
              {errors.activo.message}
            </p>
          ) : null}
        </div>
      )}

      <div className="grid gap-1">
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
          <span className="min-w-0 text-sm">
            <span className="font-medium">Atiende citas</span>
            <span className="block text-xs text-muted-foreground">
              Solo los miembros activos y atendibles cuentan como profesionales
              del plan.
            </span>
          </span>
          <Controller
            control={control}
            name="esAtendible"
            render={({ field }) => (
              <Switch
                aria-label="Atiende citas"
                checked={field.value}
                onCheckedChange={field.onChange}
                disabled={isSubmitting}
                className="after:-inset-x-3.5 after:-inset-y-3.5"
              />
            )}
          />
        </label>
        {errors.esAtendible?.message ? (
          <p className="text-sm text-destructive" role="alert">
            {errors.esAtendible.message}
          </p>
        ) : null}
      </div>

      <Controller
        control={control}
        name="serviceIds"
        render={({ field }) => (
          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">
              Servicios que puede atender
            </legend>
            {servicios.length === 0 ? (
              <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                Aún no hay servicios en tu negocio.{" "}
                <Link
                  href="/servicios"
                  className="rounded font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  Crea servicios
                </Link>{" "}
                para poder asignarlos.
              </p>
            ) : (
              <div className="grid gap-1">
                {servicios.map((servicio) => {
                  const marcado = field.value.includes(servicio.id);
                  return (
                    <label
                      key={servicio.id}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={marcado}
                        onChange={(evento) => {
                          if (evento.target.checked) {
                            field.onChange([...field.value, servicio.id]);
                          } else {
                            field.onChange(
                              field.value.filter((id) => id !== servicio.id),
                            );
                          }
                        }}
                        className="size-5 shrink-0 accent-[#087c60]"
                      />
                      <span className="min-w-0 break-words">
                        {servicio.nombre}
                        {!servicio.activo ? (
                          <span className="text-muted-foreground">
                            {" "}
                            (Inactivo)
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            {errors.serviceIds?.message ? (
              <p className="text-sm text-destructive" role="alert">
                {errors.serviceIds.message}
              </p>
            ) : null}
          </fieldset>
        )}
      />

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
          {isSubmitting ? "Guardando." : "Guardar cambios"}
        </Button>
      </div>
    </form>
  );
}
